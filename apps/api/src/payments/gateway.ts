import Stripe from 'stripe';

/**
 * The few Stripe calls Eze-Tech makes, behind one small interface so tests can use a fake and nothing else in the API
 * touches the Stripe SDK. Every money-moving call takes an idempotency key, so retrying after a crash never charges,
 * pays or refunds twice.
 */
export interface PaymentGateway {
  /** Publishable key the apps use to show Stripe's card form (safe to share). */
  readonly publishableKey: string;
  createCustomer(input: { email: string | null; name: string | null; profileId: string }): Promise<{ id: string }>;
  /** Hold (authorize) the amount on the customer's card; charged later with capture(). */
  createHold(input: { amount: number; currency: string; customerId: string; jobId: string; description: string; idempotencyKey: string }):
    Promise<{ id: string; clientSecret: string; status: string }>;
  customerSessionSecret(customerId: string): Promise<string>;
  getIntent(id: string): Promise<{ id: string; status: string; amountCapturable: number; chargeId: string | null; clientSecret: string | null }>;
  /** Stripe's fingerprint of the card behind a hold (same card = same fingerprint), for repeat-account checks. */
  cardFingerprint(intentId: string): Promise<string | null>;
  /** Charge a hold. With an amount, only that much is charged and the rest of the hold is released. */
  capture(id: string, idempotencyKey: string, amount?: number): Promise<{ status: string; chargeId: string | null }>;
  cancelHold(id: string): Promise<void>;
  transfer(input: { amount: number; currency: string; destination: string; sourceCharge: string; jobId: string; idempotencyKey: string }): Promise<{ id: string }>;
  reverseTransfer(transferId: string, amount: number, idempotencyKey: string): Promise<void>;
  refund(input: { intentId: string; amount: number; idempotencyKey: string; disputeId: string }): Promise<{ id: string; status: string }>;
  /** A technician's payout account (Stripe Accounts v2, recipient, Express dashboard). */
  createPayoutAccount(input: { email: string; name: string; country: 'CA' | 'US'; currency: string; technicianId: string; locale: string }): Promise<{ id: string }>;
  payoutsReady(accountId: string): Promise<{ ready: boolean; requirementsDue: boolean }>;
  onboardingLink(accountId: string, returnUrl: string, refreshUrl: string): Promise<string>;
  dashboardLink(accountId: string, refreshUrl: string): Promise<string>;
  /** Verifies the Stripe-Signature header and returns the event; throws if it is not from Stripe. */
  parseWebhook(rawBody: Buffer, signature: string): { id: string; type: string; data: { object: Record<string, unknown> } };
}

export class StripeGateway implements PaymentGateway {
  private readonly stripe: Stripe;
  constructor(
    secretKey: string,
    readonly publishableKey: string,
    private readonly webhookSecret: string | undefined,
  ) {
    this.stripe = new Stripe(secretKey, { appInfo: { name: 'Eze-Tech API' }, maxNetworkRetries: 2 });
  }

  async createCustomer(input: { email: string | null; name: string | null; profileId: string }) {
    const c = await this.stripe.customers.create(
      { email: input.email ?? undefined, name: input.name ?? undefined, metadata: { profile_id: input.profileId } },
      { idempotencyKey: `customer-${input.profileId}` },
    );
    return { id: c.id };
  }

  async createHold(input: { amount: number; currency: string; customerId: string; jobId: string; description: string; idempotencyKey: string }) {
    const pi = await this.stripe.paymentIntents.create(
      {
        amount: input.amount,
        currency: input.currency,
        customer: input.customerId,
        capture_method: 'manual',
        // Card only (Apple Pay / Google Pay are cards too). Never cash, never bank debits.
        allowed_payment_method_types: ['card'],
        description: input.description,
        transfer_group: `job_${input.jobId}`,
        metadata: { job_id: input.jobId },
      },
      { idempotencyKey: input.idempotencyKey },
    );
    return { id: pi.id, clientSecret: pi.client_secret!, status: pi.status };
  }

  async customerSessionSecret(customerId: string) {
    const s = await this.stripe.customerSessions.create({
      customer: customerId,
      components: { mobile_payment_element: { enabled: true, features: { payment_method_save: 'enabled', payment_method_redisplay: 'enabled', payment_method_remove: 'enabled' } } },
    });
    return s.client_secret;
  }

  async getIntent(id: string) {
    const pi = await this.stripe.paymentIntents.retrieve(id);
    const charge = typeof pi.latest_charge === 'string' ? pi.latest_charge : (pi.latest_charge?.id ?? null);
    return { id: pi.id, status: pi.status, amountCapturable: pi.amount_capturable, chargeId: charge, clientSecret: pi.client_secret };
  }

  async cardFingerprint(intentId: string) {
    const pi = await this.stripe.paymentIntents.retrieve(intentId, { expand: ['payment_method'] });
    const pm = pi.payment_method;
    return typeof pm === 'object' && pm ? (pm.card?.fingerprint ?? null) : null;
  }

  async capture(id: string, idempotencyKey: string, amount?: number) {
    const pi = await this.stripe.paymentIntents.capture(id, amount == null ? {} : { amount_to_capture: amount }, { idempotencyKey });
    const charge = typeof pi.latest_charge === 'string' ? pi.latest_charge : (pi.latest_charge?.id ?? null);
    return { status: pi.status, chargeId: charge };
  }

  async cancelHold(id: string) {
    try {
      await this.stripe.paymentIntents.cancel(id);
    } catch (e) {
      // Already cancelled (or never confirmed and expired) is fine.
      if ((e as { code?: string }).code !== 'payment_intent_unexpected_state') throw e;
    }
  }

  async transfer(input: { amount: number; currency: string; destination: string; sourceCharge: string; jobId: string; idempotencyKey: string }) {
    const t = await this.stripe.transfers.create(
      {
        amount: input.amount,
        currency: input.currency,
        destination: input.destination,
        // Ties the transfer to the customer's charge, so it can go out before the charge's funds settle.
        source_transaction: input.sourceCharge,
        transfer_group: `job_${input.jobId}`,
        metadata: { job_id: input.jobId },
      },
      { idempotencyKey: input.idempotencyKey },
    );
    return { id: t.id };
  }

  async reverseTransfer(transferId: string, amount: number, idempotencyKey: string) {
    await this.stripe.transfers.createReversal(transferId, { amount }, { idempotencyKey });
  }

  async refund(input: { intentId: string; amount: number; idempotencyKey: string; disputeId: string }) {
    const r = await this.stripe.refunds.create(
      { payment_intent: input.intentId, amount: input.amount, metadata: { dispute_id: input.disputeId } },
      { idempotencyKey: input.idempotencyKey },
    );
    return { id: r.id, status: r.status ?? 'pending' };
  }

  async createPayoutAccount(input: { email: string; name: string; country: 'CA' | 'US'; currency: string; technicianId: string; locale: string }) {
    const a = await this.stripe.v2.core.accounts.create(
      {
        contact_email: input.email,
        display_name: input.name,
        dashboard: 'express',
        identity: { country: input.country.toLowerCase() },
        defaults: {
          currency: input.currency,
          locales: [input.locale as 'en-CA'],
          // Eze-Tech sets prices and fees and covers losses (marketplace; technicians only receive transfers).
          responsibilities: { fees_collector: 'application', losses_collector: 'application' },
        },
        configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } } },
        metadata: { technician_id: input.technicianId },
        include: ['configuration.recipient', 'requirements'],
      },
      { idempotencyKey: `payout-account-${input.technicianId}` },
    );
    return { id: a.id };
  }

  async payoutsReady(accountId: string) {
    const a = await this.stripe.v2.core.accounts.retrieve(accountId, { include: ['configuration.recipient', 'requirements'] });
    const status = a.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status;
    const due = (a.requirements?.entries ?? []).some((e) => e.minimum_deadline?.status === 'currently_due' || e.minimum_deadline?.status === 'past_due');
    return { ready: status === 'active', requirementsDue: due };
  }

  async onboardingLink(accountId: string, returnUrl: string, refreshUrl: string) {
    const l = await this.stripe.v2.core.accountLinks.create({
      account: accountId,
      use_case: {
        type: 'account_onboarding',
        account_onboarding: { collection_options: { fields: 'eventually_due' }, return_url: returnUrl, refresh_url: refreshUrl },
      },
    });
    return l.url;
  }

  async dashboardLink(accountId: string, refreshUrl: string) {
    const l = await this.stripe.v2.core.accountLinks.create({
      account: accountId,
      use_case: { type: 'account_dashboard', account_dashboard: { refresh_url: refreshUrl } },
    });
    return l.url;
  }

  parseWebhook(rawBody: Buffer, signature: string) {
    if (!this.webhookSecret) throw new Error('STRIPE_WEBHOOK_SECRET is not set');
    const e = this.stripe.webhooks.constructEvent(rawBody, signature, this.webhookSecret);
    return { id: e.id, type: e.type, data: { object: e.data.object as unknown as Record<string, unknown> } };
  }
}

/** Payments are on when the server has a Stripe secret key (STRIPE_SECRET_KEY). Without it the app runs without card payments (local testing only). */
export function stripeGatewayFromEnv(): PaymentGateway | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  if (process.env.NODE_ENV === 'production' && key.startsWith('sk_test_')) {
    console.warn('Stripe is in TEST mode on a production server');
  }
  return new StripeGateway(key, process.env.STRIPE_PUBLISHABLE_KEY ?? '', process.env.STRIPE_WEBHOOK_SECRET);
}
