import type { PaymentGateway } from '../src/payments/gateway.js';

/** In-memory stand-in for Stripe. Records every call; "confirm" plays the part of the customer filling in the card form. */
export class FakeStripe implements PaymentGateway {
  readonly publishableKey = 'pk_test_fake';
  calls: { op: string; args: unknown }[] = [];
  intents = new Map<string, { id: string; status: string; amount: number }>();
  accountReady = false;
  private n = 0;
  /** Test files share one database, so each needs its own Stripe ids. */
  constructor(private readonly prefix = '') {}
  private log(op: string, args: unknown) {
    this.calls.push({ op, args });
  }
  ops(op: string) {
    return this.calls.filter((c) => c.op === op).map((c) => c.args as Record<string, unknown>);
  }
  confirm(intentId: string) {
    this.intents.get(intentId)!.status = 'requires_capture';
  }
  async createCustomer(input: { profileId: string }) {
    this.log('createCustomer', input);
    return { id: `cus_${input.profileId.slice(-4)}` };
  }
  async createHold(input: { amount: number; jobId: string; idempotencyKey: string }) {
    this.log('createHold', input);
    const id = `pi_${this.prefix}${++this.n}`;
    this.intents.set(id, { id, status: 'requires_payment_method', amount: input.amount });
    return { id, clientSecret: `${id}_secret`, status: 'requires_payment_method' };
  }
  async customerSessionSecret() {
    return 'cuss_secret';
  }
  async getIntent(id: string) {
    const i = this.intents.get(id)!;
    return { id, status: i.status, amountCapturable: i.status === 'requires_capture' ? i.amount : 0, chargeId: null, clientSecret: `${id}_secret` };
  }
  async cardFingerprint(id: string) {
    return `fp_card_${this.prefix}${id === 'pi_1' ? 'a' : 'b'}`;
  }
  async capture(id: string, idempotencyKey: string, amount?: number) {
    this.log('capture', { id, idempotencyKey, ...(amount === undefined ? {} : { amount }) });
    const i = this.intents.get(id)!;
    if (i.status !== 'requires_capture') throw Object.assign(new Error('PaymentIntent cannot be captured'), { code: 'payment_intent_unexpected_state' });
    i.status = 'succeeded';
    return { status: 'succeeded', chargeId: `ch_${id}` };
  }
  async cancelHold(id: string) {
    this.log('cancelHold', { id });
    this.intents.get(id)!.status = 'canceled';
  }
  async transfer(input: Record<string, unknown>) {
    this.log('transfer', input);
    return { id: 'tr_1' };
  }
  async reverseTransfer(transferId: string, amount: number) {
    this.log('reverseTransfer', { transferId, amount });
  }
  async refund(input: Record<string, unknown>) {
    this.log('refund', input);
    return { id: 're_1', status: 'succeeded' };
  }
  async createPayoutAccount(input: Record<string, unknown>) {
    this.log('createPayoutAccount', input);
    return { id: 'acct_tech' };
  }
  async payoutsReady() {
    return { ready: this.accountReady, requirementsDue: !this.accountReady };
  }
  async onboardingLink(accountId: string, returnUrl: string) {
    this.log('onboardingLink', { accountId, returnUrl });
    return 'https://connect.stripe.test/setup';
  }
  async dashboardLink() {
    return 'https://connect.stripe.test/dashboard';
  }
  parseWebhook(rawBody: Buffer, signature: string) {
    if (signature !== 'good') throw Object.assign(new Error('bad signature'), { type: 'StripeSignatureVerificationError' });
    return JSON.parse(rawBody.toString('utf8'));
  }
}
