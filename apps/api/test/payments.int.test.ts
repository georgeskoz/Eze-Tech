/**
 * Card payments and technician payouts, against a real Postgres (TEST_DATABASE_URL) with a fake Stripe.
 * Covers: no request without a card hold, charge when the customer confirms, 70% payout (waiting until the technician
 * finishes Stripe setup), refunds with a matching payout reversal, released holds on cancel, and the webhook.
 */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PaymentGateway } from '../src/payments/gateway.js';

const url = process.env.TEST_DATABASE_URL;
const SECRET = 'test-secret-at-least-32-characters-long!!';
const ids = {
  customer: '00000000-0000-4000-8000-0000000000b1',
  tech: '00000000-0000-4000-8000-0000000000b2',
  admin: '00000000-0000-4000-8000-0000000000b3',
};
const token = (sub: string) =>
  new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setAudience('authenticated')
    .setExpirationTime('5m').sign(new TextEncoder().encode(SECRET));

/** In-memory stand-in for Stripe. Records every call; "confirm" plays the part of the customer filling in the card form. */
class FakeStripe implements PaymentGateway {
  readonly publishableKey = 'pk_test_fake';
  calls: { op: string; args: unknown }[] = [];
  intents = new Map<string, { id: string; status: string; amount: number }>();
  accountReady = false;
  /** Next transfer fails with this error. */
  transferError: Error | null = null;
  private n = 0;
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
    const id = `pi_${++this.n}`;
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
    return `fp_card_${id === 'pi_1' ? 'a' : 'b'}`;
  }
  async capture(id: string, idempotencyKey: string) {
    this.log('capture', { id, idempotencyKey });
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
    if (this.transferError) throw this.transferError;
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

describe.skipIf(!url)('Payments', () => {
  let app: INestApplication;
  let sql: import('@eze/db').Sql;
  const stripe = new FakeStripe();
  const auth = async (who: keyof typeof ids) => ({ Authorization: `Bearer ${await token(ids[who])}` });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SUPABASE_JWT_SECRET = SECRET;
    process.env.PUBLIC_API_URL = 'https://api.eze.test';
    delete process.env.SUPABASE_URL;
    const { AppModule } = await import('../src/app.module.js');
    const { PAYMENTS } = await import('../src/common/tokens.js');
    const { createSql } = await import('@eze/db');
    sql = createSql(url, { max: 2, onnotice: () => {} });
    await sql`insert into auth.users (id, email, raw_user_meta_data) values
      (${ids.customer}, 'pay.customer@example.test', '{"full_name":"Paula"}'),
      (${ids.tech}, 'pay.tech@example.test', '{"role":"technician","full_name":"Toni Tech"}'),
      (${ids.admin}, null, '{"full_name":"Pay Admin"}')`;
    await sql`update profiles set role = 'admin' where id = ${ids.admin}`;
    await sql`update technicians set status = 'approved' where id = ${ids.tech}`;
    await sql`insert into technician_skills (technician_id, skill_id, proficiency)
              select ${ids.tech}::uuid, id, 3 from skills where slug in ('wifi', 'routers')`;
    const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PAYMENTS).useValue(stripe).compile();
    app = mod.createNestApplication({ rawBody: true });
    await app.init();
    for (const [who, audience] of [['customer', 'customer'], ['tech', 'technician']] as const) {
      const docs = await request(app.getHttpServer()).get(`/legal/current?audience=${audience}`).expect(200);
      await request(app.getHttpServer()).post('/legal/accept').set(await auth(who))
        .send({ documentIds: docs.body.map((d: { id: string }) => d.id) }).expect(201);
    }
  });
  afterAll(async () => {
    await app?.close();
    await sql?.end();
  });

  const newJob = async () => {
    const [wifi] = await sql<{ id: string }[]>`select id from services where slug = 'wifi-setup'`;
    const r = await request(app.getHttpServer()).post('/jobs').set(await auth('customer'))
      .send({ serviceId: wifi!.id, lat: 45.5019, lng: -73.5674, matchMode: 'customer_pick', addressText: '1 Rue Test' }).expect(201);
    return r.body.id as string;
  };
  /** Customer fills in Stripe's card form: hold placed, request sent. */
  const holdAndSubmit = async (jobId: string) => {
    const s = app.getHttpServer();
    const prep = await request(s).post(`/jobs/${jobId}/payment`).set(await auth('customer')).expect(201);
    stripe.confirm(prep.body.paymentIntentId);
    expect((await request(s).post(`/jobs/${jobId}/payment/check`).set(await auth('customer')).expect(201)).body).toEqual({ status: 'authorized' });
    // the card's Stripe fingerprint is kept as a one-way hash for repeat-account checks
    expect((await sql`select count(*)::int as n from account_signals where user_id = ${ids.customer} and kind = 'card'`)[0]!.n).toBeGreaterThan(0);
    await request(s).post(`/jobs/${jobId}/submit`).set(await auth('customer')).expect(201);
    return prep.body;
  };

  it('no request goes out without a card hold; the hold is the price plus Quebec sales tax', async () => {
    const s = app.getHttpServer();
    const jobId = await newJob();
    const blocked = await request(s).post(`/jobs/${jobId}/submit`).set(await auth('customer')).expect(402);
    expect(blocked.body.message).toMatch(/Add a card/);

    // only the customer who owns the job can start paying for it
    await request(s).post(`/jobs/${jobId}/payment`).set(await auth('tech')).expect(403);

    const prep = await request(s).post(`/jobs/${jobId}/payment`).set(await auth('customer')).expect(201);
    expect(prep.body).toMatchObject({
      enabled: true, subtotal: 9900, currency: 'cad', publishableKey: 'pk_test_fake', customerId: 'cus_00b1',
      customerSessionClientSecret: 'cuss_secret', paymentIntentClientSecret: expect.stringMatching(/^pi_\d+_secret$/),
    });
    // GST 5% ($4.95) + QST 9.975% ($9.88)
    expect(prep.body.tax).toBe(495 + 988);
    expect(prep.body.total).toBe(9900 + 1483);
    expect(stripe.ops('createHold')[0]).toMatchObject({ amount: 11383, jobId });
    // asking again reuses the same hold instead of making a second one
    const again = await request(s).post(`/jobs/${jobId}/payment`).set(await auth('customer')).expect(201);
    expect(again.body.paymentIntentId).toBe(prep.body.paymentIntentId);
    expect(stripe.ops('createHold')).toHaveLength(1);

    // card form not finished yet: still blocked
    await request(s).post(`/jobs/${jobId}/submit`).set(await auth('customer')).expect(402);
    stripe.confirm(prep.body.paymentIntentId);
    await request(s).post(`/jobs/${jobId}/submit`).set(await auth('customer')).expect(201);
    const [job] = await sql`select payment_status from jobs where id = ${jobId}`;
    expect(job!.payment_status).toBe('authorized');
    await request(s).post(`/jobs/${jobId}/cancel`).set(await auth('customer')).send({ reason: 'test' }).expect(201);
  });

  it('cancelling before the work releases the hold; nothing is charged', async () => {
    const jobId = await newJob();
    const prep = await holdAndSubmit(jobId);
    await request(app.getHttpServer()).post(`/jobs/${jobId}/cancel`).set(await auth('customer')).send({ reason: 'Fixed it myself' }).expect(201);
    expect(stripe.ops('cancelHold')).toContainEqual({ id: prep.paymentIntentId });
    const [p] = await sql`select p.status, j.payment_status from payments p join jobs j on j.id = p.job_id where p.job_id = ${jobId}`;
    expect(p).toEqual({ status: 'released', payment_status: 'released' });
    expect(stripe.ops('capture')).toHaveLength(0);
  });

  let paidJob = '';
  it('job done: card charged, job paid, technician payout waits for their Stripe setup, then goes out', async () => {
    const s = app.getHttpServer();
    await request(s).post('/technicians/me/online').set(await auth('tech')).send({ online: true }).expect(201);
    await request(s).post('/technicians/me/location').set(await auth('tech')).send({ lat: 45.503, lng: -73.567 }).expect(201);
    const jobId = (paidJob = await newJob());
    const prep = await holdAndSubmit(jobId);
    const picked = await request(s).post(`/jobs/${jobId}/pick`).set(await auth('customer')).send({ technicianId: ids.tech }).expect(201);
    await request(s).post(`/offers/${picked.body.offerId}/accept`).set(await auth('tech')).expect(201);
    for (const status of ['en_route', 'arrived', 'in_progress', 'pending_completion']) {
      await request(s).post(`/jobs/${jobId}/status`).set(await auth('tech')).send({ status }).expect(201);
    }
    expect(stripe.ops('capture')).toHaveLength(0); // not charged until the customer confirms
    const done = await request(s).post(`/jobs/${jobId}/status`).set(await auth('customer')).send({ status: 'completed' }).expect(201);
    expect(done.body).toMatchObject({ status: 'paid', payment_status: 'captured' });
    expect(stripe.ops('capture')).toEqual([{ id: prep.paymentIntentId, idempotencyKey: `capture-${jobId}` }]);
    const [inv] = await sql`select status, total_cents from invoices where job_id = ${jobId}`;
    expect(inv).toEqual({ status: 'paid', total_cents: 11383 });

    // The technician hasn't set up payouts: their $69.30 waits.
    expect(stripe.ops('transfer')).toHaveLength(0);
    const before = await request(s).get('/payouts').set(await auth('tech')).expect(200);
    expect(before.body).toMatchObject({ enabled: true, started: false, ready: false, waiting_cents: 6930, waiting_jobs: 1 });
    // customers can't open payout setup
    await request(s).post('/payouts/setup').set(await auth('customer')).send({}).expect(403);

    const link = await request(s).post('/payouts/setup').set(await auth('tech')).send({ country: 'CA' }).expect(201);
    expect(link.body.url).toBe('https://connect.stripe.test/setup');
    expect(stripe.ops('createPayoutAccount')[0]).toMatchObject({ email: 'pay.tech@example.test', country: 'CA', currency: 'cad', locale: 'en-CA' });
    expect(stripe.ops('onboardingLink')[0]).toMatchObject({ accountId: 'acct_tech', returnUrl: 'https://api.eze.test/payments/payouts/done' });
    expect((await request(s).get('/payouts').set(await auth('tech')).expect(200)).body).toMatchObject({ started: true, ready: false });

    // Stripe approves the account: the waiting payout goes out, tied to the customer's charge.
    stripe.accountReady = true;
    const after = await request(s).get('/payouts').set(await auth('tech')).expect(200);
    expect(after.body).toMatchObject({ ready: true, waiting_cents: 6930 }); // counted before sending
    expect(stripe.ops('transfer')).toEqual([expect.objectContaining({
      amount: 6930, currency: 'cad', destination: 'acct_tech', sourceCharge: `ch_${prep.paymentIntentId}`, idempotencyKey: `transfer-${jobId}`,
    })]);
    const pay = await request(s).get(`/jobs/${jobId}/payment`).set(await auth('tech')).expect(200);
    expect(pay.body).toMatchObject({ status: 'captured', payout_cents: 6930, payout_status: 'done' });
    // the customer sees the total, not the technician's payout
    const mine = await request(s).get(`/jobs/${jobId}/payment`).set(await auth('customer')).expect(200);
    expect(mine.body).toMatchObject({ status: 'captured', total_cents: 11383, tax_cents: 1483 });
    expect(mine.body.payout_cents).toBeUndefined();

    // Rating still works after payment (paid -> reviewed).
    await request(s).post(`/jobs/${jobId}/review`).set(await auth('customer')).send({ rating: 5 }).expect(201);
    expect((await sql`select status from jobs where id = ${jobId}`)[0]!.status).toBe('reviewed');
  });

  it('a refund decision goes back to the card with its sales tax, and the payout is reversed in proportion', async () => {
    const s = app.getHttpServer();
    const opened = await request(s).post(`/jobs/${paidJob}/disputes`).set(await auth('customer'))
      .send({ reason: 'not_fixed', details: 'Wi-Fi still drops in the bedroom' }).expect(201);
    const resolved = await request(s).post(`/admin/disputes/${opened.body.id}/resolve`).set(await auth('admin'))
      .send({ outcome: 'refund_partial', refundCents: 4950, note: 'Half back, the bedroom is still weak' }).expect(201);
    expect(resolved.body.refund_status).toBe('done');
    // half the price back = half the total including tax; half of the technician's share is reversed
    expect(stripe.ops('refund')).toEqual([expect.objectContaining({ amount: 5692, idempotencyKey: `refund-${opened.body.id}` })]);
    expect(stripe.ops('reverseTransfer')).toEqual([{ transferId: 'tr_1', amount: 3465 }]);
    const [p] = await sql`select p.status, p.refunded_cents, p.transfer_reversed_cents, j.payment_status
                          from payments p join jobs j on j.id = p.job_id where p.job_id = ${paidJob}`;
    expect(p).toEqual({ status: 'partially_refunded', refunded_cents: 5692, transfer_reversed_cents: 3465, payment_status: 'partially_refunded' });
    // the admin's follow-up list is empty: nothing failed or waiting
    expect((await request(s).get('/admin/payments').set(await auth('admin')).expect(200)).body).toEqual([]);
    expect((await request(s).get('/admin/payments?view=all').set(await auth('admin')).expect(200)).body.length).toBeGreaterThanOrEqual(3);
  });

  it('payouts and accounting pages: shares, refunds and tax add up; a refused payout can be tried again', async () => {
    const s = app.getHttpServer();
    await request(s).get('/admin/payouts').set(await auth('tech')).expect(403);
    await request(s).get('/admin/accounting').set(await auth('customer')).expect(403);
    // Alone in its own period (other tests share this database): sold and refunded late on March 31, Toronto time.
    await sql`update invoices set issued_at = '2026-04-01T02:00:00Z' where job_id = ${paidJob}`;
    await sql`update job_disputes set refunded_at = '2026-04-01T03:00:00Z' where job_id = ${paidJob}`;
    const period = 'from=2026-03-01T05:00:00.000Z&to=2026-04-01T04:00:00.000Z&tz=America/Toronto';
    const payouts = async () => {
      const { body } = await request(s).get('/admin/payouts').set(await auth('admin')).expect(200);
      const mine = (x: { technician_id: string }) => x.technician_id === ids.tech;
      return { ...body, technicians: body.technicians.filter(mine), jobs: body.jobs.filter(mine) };
    };
    const books = async () => (await request(s).get(`/admin/accounting?${period}`).set(await auth('admin')).expect(200)).body;

    // $99 job, $69.30 to the technician; then half refunded: $34.65 stays with them.
    expect(await payouts()).toMatchObject({
      enabled: true,
      technicians: [{ technician_id: ids.tech, name: 'Toni Tech', currency: 'cad', payouts_ready: true, sent_cents: 3465, sent_week_cents: 3465, waiting_cents: 0, failed_cents: 0, jobs: 1 }],
      jobs: [{ job_id: paidJob, state: 'sent', amount_cents: 3465 }],
    });
    const b = await books();
    expect(b.totals).toEqual([{
      currency: 'cad', invoices: 1, sales_cents: 9900, refunds_cents: 4950, tax_cents: 1483 - 742, total_cents: 11383 - 5692,
      technician_cents: 3465, platform_cents: 1485, unpaid_cents: 0,
    }]);
    expect(b.months).toEqual([expect.objectContaining({ month: '2026-03', platform_cents: 1485 })]);
    expect(b.taxes).toEqual([
      expect.objectContaining({ name: 'GST', region: 'QC', rate: 5, taxable_cents: 4950, tax_cents: 247 }),
      expect.objectContaining({ name: 'QST', region: 'QC', rate: 9.975, taxable_cents: 4950, tax_cents: 494 }),
    ]);
    const lines = (await request(s).get(`/admin/accounting/ledger?${period}`).set(await auth('admin')).expect(200)).body;
    expect(lines.map((l: { kind: string; total_cents: number }) => [l.kind, l.total_cents])).toEqual([['sale', 11383], ['refund', -5692]]);
    for (const l of lines) expect(l.subtotal_cents + l.tax_cents).toBe(l.total_cents);
    for (const l of lines) expect(l.technician_cents + l.platform_cents).toBe(l.subtotal_cents);
    await request(s).get(`/admin/accounting?${period.replace('America/Toronto', 'Mars/Base')}`).set(await auth('admin')).expect(400);

    // A payout Stripe refuses waits for a person; trying again is a new request, unless Stripe's answer never came.
    await sql`update payments set transfer_status = 'waiting', stripe_transfer_id = null, transferred_at = null, transfer_reversed_cents = 0 where job_id = ${paidJob}`;
    const keys = () => stripe.ops('transfer').map((c) => c.idempotencyKey).slice(-1)[0];
    const retry = async (code = 201) => request(s).post(`/admin/payouts/${paidJob}/retry`).set(await auth('admin')).expect(code);
    stripe.transferError = Object.assign(new Error('Connection lost'), { type: 'StripeConnectionError' });
    await request(s).post('/admin/payments/retry').set(await auth('admin')).expect(201);
    expect(keys()).toBe(`transfer-${paidJob}`);
    expect((await payouts()).jobs[0]).toMatchObject({ state: 'failed', amount_cents: 3465, error: 'Connection lost' });
    stripe.transferError = Object.assign(new Error('Insufficient funds'), { type: 'StripeInvalidRequestError' });
    expect((await retry()).body).toEqual({ status: 'failed' });
    expect(keys()).toBe(`transfer-${paidJob}`);
    stripe.transferError = null;
    expect((await retry()).body).toEqual({ status: 'done' });
    expect(keys()).toBe(`transfer-${paidJob}-1`);
    expect((await payouts()).jobs[0]).toMatchObject({ state: 'sent', amount_cents: 3465, error: null });
    await retry(409); // already sent
  });

  it('Stripe webhook: signature checked, each event applied once', async () => {
    const s = app.getHttpServer();
    const jobId = await newJob();
    const prep = await request(s).post(`/jobs/${jobId}/payment`).set(await auth('customer')).expect(201);
    const event = { id: 'evt_1', type: 'payment_intent.amount_capturable_updated', data: { object: { id: prep.body.paymentIntentId } } };
    await request(s).post('/payments/webhook').set('stripe-signature', 'forged').set('content-type', 'application/json').send(JSON.stringify(event)).expect(400);
    await request(s).post('/payments/webhook').set('stripe-signature', 'good').set('content-type', 'application/json').send(JSON.stringify(event)).expect(200);
    expect((await sql`select status from payments where job_id = ${jobId}`)[0]!.status).toBe('authorized');
    const dup = await request(s).post('/payments/webhook').set('stripe-signature', 'good').set('content-type', 'application/json').send(JSON.stringify(event)).expect(200);
    expect(dup.body).toEqual({ received: true, duplicate: true });

    // The follow-up sweep releases holds on requests that were never sent.
    await sql`alter table payments disable trigger payments_updated_at`;
    await sql`update payments set updated_at = now() - interval '3 hours' where job_id = ${jobId}`;
    await sql`alter table payments enable trigger payments_updated_at`;
    const swept = await request(s).post('/admin/payments/retry').set(await auth('admin')).expect(201);
    expect(swept.body.released).toBe(1);
    expect((await sql`select status from payments where job_id = ${jobId}`)[0]!.status).toBe('released');
  });
});
