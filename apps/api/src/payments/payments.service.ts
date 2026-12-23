import { RepeatAccountsService } from '../accounts/repeat-accounts.service.js';
import { ConflictException, HttpException, HttpStatus, Inject, Injectable, Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit, Optional } from '@nestjs/common';
import type { Sql } from '@eze/db';
import type { AuthUser } from '../auth/auth.guard.js';
import { PAYMENTS, SQL } from '../common/tokens.js';
import type { PaymentGateway } from './gateway.js';

type PaymentRow = {
  id: string;
  job_id: string;
  stripe_payment_intent_id: string | null;
  amount_cents: number;
  subtotal_cents: number;
  tax_cents: number;
  /** Packages: the courier's tip, and the part of the hold kept for a possible trip back. */
  tip_cents: number;
  return_hold_cents: number;
  currency: string;
  status: string;
  stripe_charge_id: string | null;
  technician_id: string | null;
  transfer_amount_cents: number | null;
  stripe_transfer_id: string | null;
  transfer_status: string;
  transfer_reversed_cents: number;
  refunded_cents: number;
};

/**
 * How much of a technician's payout goes back for a refund. Same proportion as the price refunded; a tip stays with the
 * courier unless the whole charge is refunded.
 */
export function payoutCut(payout: number, tip: number, charged: number, refunded: number): number {
  if (refunded <= 0) return 0;
  if (refunded >= charged) return payout;
  return Math.min(payout - tip, Math.round(((payout - tip) * refunded) / Math.max(1, charged - tip)));
}

const ENDED_WITHOUT_WORK = ['cancelled', 'expired'];
const WORK_DONE = ['completed', 'paid', 'reviewed'];
/** A card held for a request the customer never sent is released after this long. */
const ABANDONED_DRAFT_MINUTES = 120;

export class PaymentRequired extends HttpException {
  constructor(message: string) {
    super({ statusCode: 402, message, code: 'PAYMENT_REQUIRED' }, HttpStatus.PAYMENT_REQUIRED);
  }
}

/**
 * Card payments and technician payouts.
 * - Booking: the job's total (flat price + sales tax) is held on the customer's card (authorized, not charged).
 * - Done: when the customer (or an admin) confirms the job is done, the card is charged and the job becomes "paid".
 * - Payout: the technician's share from the invoice (70% of the pre-tax price) is transferred to their Stripe account.
 *   If they haven't finished payout setup yet, it waits and goes out as soon as they have.
 * - Cancelled or expired before the work: the hold is released, nothing is charged.
 * - Refunds come from "report a problem" decisions. The technician's transfer is reduced in the same proportion.
 * Without STRIPE_SECRET_KEY the gateway is null and payments are off (local testing only).
 */
@Injectable()
export class PaymentsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Payments');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Optional() @Inject(PAYMENTS) private readonly gateway: PaymentGateway | null,
    @Inject(RepeatAccountsService) private readonly repeat: RepeatAccountsService,
  ) {}

  get enabled() {
    return !!this.gateway;
  }

  private get stripe(): PaymentGateway {
    if (!this.gateway) throw new ConflictException('Card payments are not set up on this server yet');
    return this.gateway;
  }

  onModuleInit() {
    const every = Number(process.env.PAYMENTS_SWEEP_SECONDS ?? 60);
    if (this.gateway && every > 0 && process.env.NODE_ENV !== 'test') {
      this.timer = setInterval(() => void this.reconcile().catch((e) => this.log.error(`sweep failed: ${String(e)}`)), every * 1000);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async payment(jobId: string) {
    const [p] = await this.sql<PaymentRow[]>`select * from public.payments where job_id = ${jobId}::uuid`;
    return p ?? null;
  }

  private async setJobPaymentStatus(jobId: string, status: string) {
    await this.sql`update public.jobs set payment_status = ${status}::public.payment_status where id = ${jobId}::uuid`;
  }

  // ---------------------------------------------------------------- booking

  /**
   * What to hold for a job: flat price + sales tax where they are. Packages add the tip (no tax on it) and, on top of
   * what they will pay, the price of a trip back, which is only charged if the delivery fails.
   */
  async quote(jobId: string) {
    const [job] = await this.sql<{ price_cents: number | null; tip_cents: number; return_fee_cents: number; currency: string; tax_country_code: string | null; tax_region_code: string | null }[]>`
      select j.price_cents, j.currency, j.tax_country_code, j.tax_region_code, j.tip_cents, coalesce(d.return_fee_cents, 0) as return_fee_cents
      from public.jobs j left join public.package_deliveries d on d.job_id = j.id where j.id = ${jobId}::uuid`;
    if (!job || job.price_cents == null) throw new NotFoundException('Job not found');
    const taxOn = (cents: number) => this.sql<{ name: string; rate: string; amount_cents: number }[]>`
      select name, rate, amount_cents from public.compute_taxes(${job.tax_country_code}, ${job.tax_region_code}, ${cents})`;
    const sum = (rows: { amount_cents: number }[]) => rows.reduce((s, t) => s + Number(t.amount_cents), 0);
    const taxes = await taxOn(job.price_cents);
    const tax = sum(taxes);
    const withReturn = job.price_cents + job.return_fee_cents;
    // A returned package pays the delivery and the trip back but no tip, so the hold covers whichever ends up higher.
    const pay = job.price_cents + tax + job.tip_cents;
    const returnHold = job.return_fee_cents ? Math.max(0, withReturn + sum(await taxOn(withReturn)) - pay) : 0;
    return { subtotal: job.price_cents, tax, tip: job.tip_cents, returnHold, total: pay + returnHold, currency: job.currency, taxes };
  }

  /**
   * Customer is about to send a request: put a hold on their card for the total. Returns what the app needs to show
   * Stripe's card form (PaymentSheet). Calling it again reuses the same hold.
   */
  async prepare(jobId: string, user: AuthUser) {
    const [job] = await this.sql<{ customer_id: string; status: string; title: string }[]>`
      select customer_id, status, title from public.jobs where id = ${jobId}::uuid`;
    if (!job || job.customer_id !== user.id) throw new NotFoundException('Job not found');
    if (job.status !== 'draft') throw new ConflictException('This request was already sent');
    const q = await this.quote(jobId);
    if (!this.gateway) return { enabled: false as const, ...q };

    const customerId = await this.stripeCustomer(user.id);
    const existing = await this.payment(jobId);
    if (existing?.status === 'authorized' && existing.amount_cents === q.total) {
      return { enabled: true as const, alreadyAuthorized: true, ...q };
    }
    let intentId: string;
    let clientSecret: string;
    const reuse = existing?.stripe_payment_intent_id && existing.status === 'requires_payment' && existing.amount_cents === q.total
      ? await this.stripe.getIntent(existing.stripe_payment_intent_id) : null;
    if (reuse && reuse.clientSecret && ['requires_payment_method', 'requires_confirmation', 'requires_action'].includes(reuse.status)) {
      intentId = reuse.id;
      clientSecret = reuse.clientSecret;
    } else {
      if (existing?.stripe_payment_intent_id && ['requires_payment', 'authorized'].includes(existing.status)) {
        await this.stripe.cancelHold(existing.stripe_payment_intent_id); // amount changed: replace the old hold
      }
      const hold = await this.stripe.createHold({
        amount: q.total, currency: q.currency, customerId, jobId, description: `Eze-Tech: ${job.title}`,
        idempotencyKey: `hold-${jobId}-${q.total}-${existing?.stripe_payment_intent_id ?? 'first'}`,
      });
      intentId = hold.id;
      clientSecret = hold.clientSecret;
      await this.sql`
        insert into public.payments (job_id, customer_id, stripe_payment_intent_id, amount_cents, subtotal_cents, tax_cents, tip_cents, return_hold_cents, currency, status)
        values (${jobId}::uuid, ${user.id}::uuid, ${hold.id}, ${q.total}, ${q.subtotal}, ${q.tax}, ${q.tip}, ${q.returnHold}, ${q.currency}, 'requires_payment')
        on conflict (job_id) do update set stripe_payment_intent_id = excluded.stripe_payment_intent_id, amount_cents = excluded.amount_cents,
          subtotal_cents = excluded.subtotal_cents, tax_cents = excluded.tax_cents, tip_cents = excluded.tip_cents,
          return_hold_cents = excluded.return_hold_cents, currency = excluded.currency,
          status = 'requires_payment', authorized_at = null, released_at = null, last_error = null`;
    }
    return {
      enabled: true as const,
      alreadyAuthorized: false,
      ...q,
      publishableKey: this.stripe.publishableKey,
      customerId,
      customerSessionClientSecret: await this.stripe.customerSessionSecret(customerId),
      paymentIntentClientSecret: clientSecret,
      paymentIntentId: intentId,
    };
  }

  private async stripeCustomer(profileId: string) {
    const [p] = await this.sql<{ stripe_customer_id: string | null; email: string | null; full_name: string | null }[]>`
      select stripe_customer_id, email, full_name from public.profiles where id = ${profileId}::uuid`;
    if (p?.stripe_customer_id) return p.stripe_customer_id;
    const c = await this.stripe.createCustomer({ email: p?.email ?? null, name: p?.full_name ?? null, profileId });
    await this.sql`update public.profiles set stripe_customer_id = ${c.id} where id = ${profileId}::uuid and stripe_customer_id is null`;
    return c.id;
  }

  /** Asks Stripe whether the hold went through (the app also tells us right after the card form closes). */
  async refreshHold(jobId: string) {
    const p = await this.payment(jobId);
    if (!p?.stripe_payment_intent_id) return null;
    if (p.status !== 'requires_payment') return p.status;
    const pi = await this.stripe.getIntent(p.stripe_payment_intent_id);
    if (pi.status === 'requires_capture') await this.markAuthorized(p.stripe_payment_intent_id);
    return pi.status === 'requires_capture' ? 'authorized' : p.status;
  }

  private async markAuthorized(intentId: string) {
    const [p] = await this.sql<{ job_id: string }[]>`
      update public.payments set status = 'authorized', authorized_at = now(), last_error = null
      where stripe_payment_intent_id = ${intentId} and status = 'requires_payment' returning job_id`;
    if (p) {
      await this.setJobPaymentStatus(p.job_id, 'authorized');
      await this.rememberCard(p.job_id, intentId);
    }
  }

  /** Same card as a blocked account? Flagged for an admin (repeat-account checks). Never blocks the payment. */
  private async rememberCard(jobId: string, intentId: string) {
    try {
      const fp = await this.stripe.cardFingerprint(intentId);
      const [j] = await this.sql<{ customer_id: string }[]>`select customer_id from public.jobs where id = ${jobId}::uuid`;
      if (fp && j) await this.repeat.record(j.customer_id, [{ kind: 'card', value: fp }]);
    } catch (e) {
      this.log.error(`card fingerprint for job ${jobId} failed: ${String(e)}`);
    }
  }

  /** Requests are only sent once the card hold is in place (card only, never cash). */
  async requireHold(jobId: string) {
    if (!this.gateway) return;
    const status = await this.refreshHold(jobId);
    if (status !== 'authorized') throw new PaymentRequired('Add a card to send your request. You are only charged once the job is done.');
  }

  // ---------------------------------------------------------------- job ends

  /** The job is done: charge the card, mark the job paid, then pay the technician. Never throws (the sweep retries). */
  async afterCompleted(jobId: string) {
    if (!this.gateway) return;
    try {
      await this.capture(jobId);
    } catch (e) {
      this.log.error(`capture for job ${jobId} failed: ${String(e)}`);
    }
  }

  async capture(jobId: string) {
    const p = await this.payment(jobId);
    if (!p || p.status !== 'authorized' || !p.stripe_payment_intent_id) return p?.status ?? null;
    // Packages: charge what the invoice says (delivered: no return trip; returned: no tip). The rest of the hold is released.
    const [inv] = p.return_hold_cents > 0 || p.tip_cents > 0
      ? await this.sql<{ subtotal_cents: number; tax_total_cents: number; tip_cents: number; total_cents: number }[]>`
          select subtotal_cents, tax_total_cents, tip_cents, total_cents from public.invoices where job_id = ${jobId}::uuid`
      : [];
    try {
      const r = inv && inv.total_cents < p.amount_cents
        ? await this.stripe.capture(p.stripe_payment_intent_id, `capture-${jobId}`, inv.total_cents)
        : await this.stripe.capture(p.stripe_payment_intent_id, `capture-${jobId}`);
      if (r.status !== 'succeeded') throw new Error(`capture returned ${r.status}`);
      await this.sql.begin(async (tx) => {
        await tx`update public.payments set status = 'captured', captured_at = now(), stripe_charge_id = ${r.chargeId}, last_error = null
                 where id = ${p.id}::uuid and status = 'authorized'`;
        if (inv) {
          await tx`update public.payments set amount_cents = least(amount_cents, ${inv.total_cents}), subtotal_cents = ${inv.subtotal_cents},
                     tax_cents = ${inv.tax_total_cents}, tip_cents = ${inv.tip_cents}, return_hold_cents = 0 where id = ${p.id}::uuid`;
        }
        await tx`update public.jobs set payment_status = 'captured' where id = ${jobId}::uuid`;
        await tx`select set_config('eze.status_note', 'Card charged', true)`;
        await tx`update public.jobs set status = 'paid' where id = ${jobId}::uuid and status = 'completed'`;
        await tx`update public.invoices set status = 'paid' where job_id = ${jobId}::uuid and status = 'issued'`;
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // The hold expired or was cancelled at Stripe: it can't be charged any more, an admin has to follow up.
      const dead = /expired|canceled|cancelled|unexpected_state/i.test(msg) || (e as { code?: string }).code === 'payment_intent_unexpected_state';
      await this.sql`update public.payments set last_error = ${msg.slice(0, 500)}, status = ${dead ? 'failed' : p.status}
                     where id = ${p.id}::uuid`;
      if (dead) await this.setJobPaymentStatus(jobId, 'failed');
      throw e;
    }
    await this.payTechnician(jobId).catch((e) => this.log.error(`payout for job ${jobId} failed: ${String(e)}`));
    return 'captured';
  }

  /** Cancelled or expired before any work: release the hold so nothing is charged. */
  async release(jobId: string) {
    if (!this.gateway) return;
    const p = await this.payment(jobId);
    if (!p?.stripe_payment_intent_id || !['requires_payment', 'authorized'].includes(p.status)) return;
    await this.stripe.cancelHold(p.stripe_payment_intent_id);
    await this.sql`update public.payments set status = 'released', released_at = now() where id = ${p.id}::uuid and status = ${p.status}`;
    await this.setJobPaymentStatus(jobId, 'released');
  }

  /** Same as release, but never throws (used right after a cancel; the sweep retries). */
  async releaseQuietly(jobId: string) {
    await this.release(jobId).catch((e) => this.log.error(`release for job ${jobId} failed: ${String(e)}`));
  }

  // ---------------------------------------------------------------- technician payouts

  /** Sends the technician's share for a paid job, if their payout account is ready; otherwise marks it waiting. */
  async payTechnician(jobId: string) {
    const p = await this.payment(jobId);
    if (!p || !['captured', 'partially_refunded'].includes(p.status) || !['none', 'waiting'].includes(p.transfer_status)) return p?.transfer_status ?? null;
    const [inv] = await this.sql<{ technician_id: string | null; technician_payout_cents: number }[]>`
      select technician_id, technician_payout_cents from public.invoices where job_id = ${jobId}::uuid`;
    if (!inv?.technician_id) return 'none';
    // Refunds made before the payout reduce it in the same proportion.
    const share = Math.max(0, inv.technician_payout_cents - payoutCut(inv.technician_payout_cents, p.tip_cents, p.amount_cents, p.refunded_cents));
    const [tech] = await this.sql<{ stripe_account_id: string | null; payouts_ready: boolean }[]>`
      select stripe_account_id, payouts_ready from public.technicians where id = ${inv.technician_id}::uuid`;
    let ready = !!tech?.payouts_ready;
    if (!ready && tech?.stripe_account_id) ready = (await this.checkPayouts(inv.technician_id, tech.stripe_account_id)).ready;
    if (share === 0 || !ready || !tech?.stripe_account_id || !p.stripe_charge_id) {
      await this.sql`update public.payments set technician_id = ${inv.technician_id}::uuid, transfer_amount_cents = ${share},
                     transfer_status = ${share === 0 ? 'done' : 'waiting'} where id = ${p.id}::uuid`;
      return share === 0 ? 'done' : 'waiting';
    }
    try {
      const t = await this.stripe.transfer({
        amount: share, currency: p.currency, destination: tech.stripe_account_id, sourceCharge: p.stripe_charge_id, jobId,
        idempotencyKey: `transfer-${jobId}`,
      });
      await this.sql`update public.payments set technician_id = ${inv.technician_id}::uuid, transfer_amount_cents = ${share},
                     stripe_transfer_id = ${t.id}, transfer_status = 'done', last_error = null where id = ${p.id}::uuid`;
      return 'done';
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await this.sql`update public.payments set technician_id = ${inv.technician_id}::uuid, transfer_amount_cents = ${share},
                     transfer_status = 'failed', last_error = ${msg.slice(0, 500)} where id = ${p.id}::uuid`;
      throw e;
    }
  }

  private async checkPayouts(technicianId: string, accountId: string) {
    const r = await this.stripe.payoutsReady(accountId);
    await this.sql`update public.technicians set payouts_ready = ${r.ready}, payouts_checked_at = now() where id = ${technicianId}::uuid`;
    return r;
  }

  /** What the technician's payout setup looks like now. */
  async payoutStatus(user: AuthUser) {
    const [t] = await this.sql<{ stripe_account_id: string | null; payouts_ready: boolean }[]>`
      select stripe_account_id, payouts_ready from public.technicians where id = ${user.id}::uuid`;
    if (!t) throw new NotFoundException();
    const [w] = await this.sql<{ waiting_cents: number; waiting_jobs: number }[]>`
      select coalesce(sum(transfer_amount_cents), 0)::int as waiting_cents, count(*)::int as waiting_jobs
      from public.payments where technician_id = ${user.id}::uuid and transfer_status = 'waiting'`;
    if (!this.gateway) return { enabled: false, started: false, ready: false, requirementsDue: false, ...w! };
    if (!t.stripe_account_id) return { enabled: true, started: false, ready: false, requirementsDue: true, ...w! };
    const r = await this.checkPayouts(user.id, t.stripe_account_id);
    if (r.ready && w!.waiting_jobs > 0) await this.payWaiting(user.id);
    return { enabled: true, started: true, ready: r.ready, requirementsDue: r.requirementsDue, ...w! };
  }

  /** Creates the technician's Stripe payout account if needed and returns the Stripe-hosted setup page to open in the browser. */
  async payoutSetupLink(user: AuthUser, country: 'CA' | 'US') {
    const [t] = await this.sql<{ stripe_account_id: string | null; email: string | null; full_name: string | null; locale: string | null }[]>`
      select t.stripe_account_id, p.email, p.full_name, p.locale from public.technicians t join public.profiles p using (id)
      where t.id = ${user.id}::uuid`;
    if (!t) throw new NotFoundException();
    let accountId = t.stripe_account_id;
    if (!accountId) {
      if (!t.email) throw new ConflictException('Add an email address to your account first');
      const a = await this.stripe.createPayoutAccount({
        email: t.email, name: t.full_name ?? 'Eze-Tech technician', country, currency: country === 'US' ? 'usd' : 'cad',
        technicianId: user.id, locale: t.locale === 'fr' ? 'fr-CA' : country === 'US' ? 'en-US' : 'en-CA',
      });
      accountId = a.id;
      await this.sql`update public.technicians set stripe_account_id = ${accountId} where id = ${user.id}::uuid and stripe_account_id is null`;
    }
    const base = this.publicUrl();
    return { url: await this.stripe.onboardingLink(accountId, `${base}/payments/payouts/done`, `${base}/payments/payouts/expired`) };
  }

  /** One-time link to the technician's Stripe Express dashboard (balance, payouts, bank account). */
  async payoutDashboardLink(user: AuthUser) {
    const [t] = await this.sql<{ stripe_account_id: string | null }[]>`select stripe_account_id from public.technicians where id = ${user.id}::uuid`;
    if (!t?.stripe_account_id) throw new ConflictException('Set up payouts first');
    return { url: await this.stripe.dashboardLink(t.stripe_account_id, `${this.publicUrl()}/payments/payouts/expired`) };
  }

  private publicUrl() {
    return (process.env.PUBLIC_API_URL ?? `http://localhost:${process.env.API_PORT ?? 4000}`).replace(/\/$/, '');
  }

  private async payWaiting(technicianId: string) {
    const jobs = await this.sql<{ job_id: string }[]>`
      select job_id from public.payments where technician_id = ${technicianId}::uuid and transfer_status = 'waiting'`;
    for (const j of jobs) await this.payTechnician(j.job_id).catch((e) => this.log.error(`payout for job ${j.job_id} failed: ${String(e)}`));
  }

  // ---------------------------------------------------------------- refunds

  /**
   * Carries out an admin's refund decision on a dispute. refund_cents is the pre-tax amount the admin chose; the card
   * gets that plus the matching sales tax back. The technician's transfer is reversed in the same proportion.
   */
  async refundDispute(disputeId: string) {
    const [d] = await this.sql<{ id: string; job_id: string; refund_cents: number | null; refund_status: string }[]>`
      select id, job_id, refund_cents, refund_status from public.job_disputes where id = ${disputeId}::uuid`;
    if (!d || d.refund_status !== 'pending' || !d.refund_cents) return d?.refund_status ?? null;
    if (!this.gateway) return 'pending';
    const p = await this.payment(d.job_id);
    if (!p || !p.stripe_payment_intent_id || !['captured', 'partially_refunded'].includes(p.status)) {
      // Nothing was charged (cancelled before the work, or the card was never charged): nothing to send back.
      const reason = p && ['requires_payment', 'authorized'].includes(p.status) ? null : 'The card was never charged for this job';
      if (reason) await this.sql`update public.job_disputes set refund_status = 'none', refund_error = ${reason} where id = ${d.id}::uuid`;
      return reason ? 'none' : 'pending';
    }
    // A full refund includes the tip; a partial one leaves it with the courier.
    const refundable = d.refund_cents >= p.subtotal_cents ? p.amount_cents : p.amount_cents - p.tip_cents;
    const card = Math.min(Math.round((d.refund_cents * refundable) / Math.max(1, p.subtotal_cents)), p.amount_cents - p.refunded_cents);
    if (card <= 0) {
      await this.sql`update public.job_disputes set refund_status = 'none', refund_error = 'Already fully refunded' where id = ${d.id}::uuid`;
      return 'none';
    }
    try {
      const r = await this.stripe.refund({ intentId: p.stripe_payment_intent_id, amount: card, idempotencyKey: `refund-${d.id}`, disputeId: d.id });
      let reversed = 0;
      if (p.transfer_status === 'done' && p.stripe_transfer_id && p.transfer_amount_cents) {
        const cut = (refunded: number) => payoutCut(p.transfer_amount_cents!, p.tip_cents, p.amount_cents, refunded);
        reversed = Math.min(cut(p.refunded_cents + card) - cut(p.refunded_cents), p.transfer_amount_cents - p.transfer_reversed_cents);
        if (reversed > 0) await this.stripe.reverseTransfer(p.stripe_transfer_id, reversed, `reverse-${d.id}`);
      }
      const refunded = p.refunded_cents + card;
      const status = refunded >= p.amount_cents ? 'refunded' : 'partially_refunded';
      await this.sql.begin(async (tx) => {
        await tx`update public.job_disputes set refund_status = 'done', stripe_refund_id = ${r.id}, refund_error = null where id = ${d.id}::uuid`;
        await tx`update public.payments set refunded_cents = ${refunded}, transfer_reversed_cents = transfer_reversed_cents + ${reversed},
                 status = ${status} where id = ${p.id}::uuid`;
        await tx`update public.jobs set payment_status = ${status}::public.payment_status where id = ${d.job_id}::uuid`;
      });
      return 'done';
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await this.sql`update public.job_disputes set refund_status = 'failed', refund_error = ${msg.slice(0, 500)} where id = ${d.id}::uuid`;
      return 'failed';
    }
  }

  // ---------------------------------------------------------------- follow-up sweep

  /**
   * Runs every minute: releases holds on cancelled/expired/abandoned requests, charges finished jobs whose charge
   * didn't go through right away, sends waiting payouts and pending refunds. Safe to run twice (idempotency keys).
   */
  async reconcile() {
    if (!this.gateway) return { released: 0, captured: 0, paid: 0, refunded: 0 };
    const out = { released: 0, captured: 0, paid: 0, refunded: 0 };
    const toRelease = await this.sql<{ job_id: string }[]>`
      select p.job_id from public.payments p join public.jobs j on j.id = p.job_id
      where p.status in ('requires_payment', 'authorized')
        and (j.status = any(${ENDED_WITHOUT_WORK}::public.job_status[])
             or (j.status = 'draft' and p.updated_at < now() - make_interval(mins => ${ABANDONED_DRAFT_MINUTES})))
      limit 50`;
    for (const r of toRelease) await this.release(r.job_id).then(() => out.released++, (e) => this.log.error(String(e)));

    const toCapture = await this.sql<{ job_id: string }[]>`
      select p.job_id from public.payments p join public.jobs j on j.id = p.job_id
      where p.status = 'authorized' and j.status = any(${WORK_DONE}::public.job_status[]) limit 50`;
    for (const r of toCapture) await this.capture(r.job_id).then(() => out.captured++, (e) => this.log.error(String(e)));

    const toPay = await this.sql<{ job_id: string }[]>`
      select p.job_id from public.payments p left join public.technicians t on t.id = p.technician_id
      where p.status in ('captured', 'partially_refunded')
        and (p.transfer_status = 'none'
             or (p.transfer_status = 'waiting' and t.stripe_account_id is not null
                 and (t.payouts_ready or t.payouts_checked_at is null or t.payouts_checked_at < now() - interval '15 minutes')))
      limit 50`;
    for (const r of toPay) {
      const s = await this.payTechnician(r.job_id).catch((e) => (this.log.error(String(e)), 'failed'));
      if (s === 'done') out.paid++;
    }

    const toRefund = await this.sql<{ id: string }[]>`select id from public.job_disputes where refund_status = 'pending' and refund_cents > 0 limit 50`;
    for (const r of toRefund) if ((await this.refundDispute(r.id)) === 'done') out.refunded++;
    return out;
  }

  // ---------------------------------------------------------------- Stripe webhook

  async handleWebhook(rawBody: Buffer, signature: string) {
    const event = this.stripe.parseWebhook(rawBody, signature);
    const [fresh] = await this.sql`insert into public.stripe_events (id, type) values (${event.id}, ${event.type}) on conflict do nothing returning id`;
    if (!fresh) return { received: true, duplicate: true };
    const obj = event.data.object as { id?: string; status?: string; last_payment_error?: { message?: string } };
    switch (event.type) {
      case 'payment_intent.amount_capturable_updated':
        if (obj.id) await this.markAuthorized(obj.id);
        break;
      case 'payment_intent.canceled':
        if (obj.id) {
          const [p] = await this.sql<{ job_id: string; status: string }[]>`
            update public.payments set status = case when status = 'authorized' and exists
                     (select 1 from public.jobs j where j.id = payments.job_id and j.status = any(${WORK_DONE}::public.job_status[]))
                   then 'failed' else 'released' end,
                   released_at = now()
            where stripe_payment_intent_id = ${obj.id} and status in ('requires_payment', 'authorized') returning job_id, status`;
          if (p) await this.setJobPaymentStatus(p.job_id, p.status);
        }
        break;
      case 'payment_intent.payment_failed':
        if (obj.id) await this.sql`update public.payments set last_error = ${obj.last_payment_error?.message?.slice(0, 500) ?? 'Card declined'}
                                   where stripe_payment_intent_id = ${obj.id}`;
        break;
      default:
        break;
    }
    return { received: true };
  }

  // ---------------------------------------------------------------- reading

  /** Payment summary for a job (customer, assigned technician or admin). */
  async summary(jobId: string, user: AuthUser) {
    const [job] = await this.sql<{ customer_id: string; assigned_technician_id: string | null }[]>`
      select customer_id, assigned_technician_id from public.jobs where id = ${jobId}::uuid`;
    if (!job || (user.role !== 'admin' && job.customer_id !== user.id && job.assigned_technician_id !== user.id)) throw new NotFoundException('Job not found');
    const p = await this.payment(jobId);
    const isTech = user.role !== 'admin' && job.assigned_technician_id === user.id;
    return {
      enabled: this.enabled,
      status: p?.status ?? 'requires_payment',
      total_cents: p?.amount_cents ?? null,
      tax_cents: p?.tax_cents ?? null,
      tip_cents: p?.tip_cents ?? 0,
      return_hold_cents: p?.return_hold_cents ?? 0,
      currency: p?.currency ?? null,
      refunded_cents: p?.refunded_cents ?? 0,
      // The technician and admins see the payout; customers don't need to.
      ...(user.role === 'admin' || isTech
        ? { payout_cents: p?.transfer_amount_cents ?? null, payout_status: p?.transfer_status ?? 'none', payout_reversed_cents: p?.transfer_reversed_cents ?? 0 }
        : {}),
    };
  }
}
