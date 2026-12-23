/**
 * Send a package, end to end, against a real Postgres (TEST_DATABASE_URL) with a fake Stripe: price, order, card hold with
 * the return trip set aside, courier opt-in and approval, the ring, pickup photo, code at the door, what is charged and
 * paid out, a failed delivery that goes back, a refusal at the pickup, and who may see names, phones and the code.
 */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PACKAGE_TERMS_VERSION } from '@eze/shared';
import { FakeStripe } from './fake-stripe.js';

const url = process.env.TEST_DATABASE_URL;
const SECRET = 'test-secret-at-least-32-characters-long!!';
const ids = {
  customer: '00000000-0000-4000-8000-0000000f0001',
  other: '00000000-0000-4000-8000-0000000f0002',
  courier: '00000000-0000-4000-8000-0000000f0003',
  admin: '00000000-0000-4000-8000-0000000f0004',
};
const token = (sub: string) =>
  new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setAudience('authenticated')
    .setExpirationTime('5m').sign(new TextEncoder().encode(SECRET));

// Somewhere none of the other test technicians are.
const PICKUP = { lat: 46.8139, lng: -71.208, countryCode: 'CA', regionCode: 'QC' };
const DROPOFF = { lat: 46.8339, lng: -71.258, countryCode: 'CA', regionCode: 'QC' };

describe.skipIf(!url)('Packages', () => {
  let app: INestApplication;
  let sql: import('@eze/db').Sql;
  const stripe = new FakeStripe('pkg');
  stripe.accountReady = true;
  type Who = keyof typeof ids;
  const auth = async (who: Who) => ({ Authorization: `Bearer ${await token(ids[who])}` });
  const post = async (who: Who, path: string, body: object = {}) => request(app.getHttpServer()).post(path).set(await auth(who)).send(body);
  const get = async (who: Who, path: string) => request(app.getHttpServer()).get(path).set(await auth(who));
  const photo = (who: Who, n: string) => `${ids[who]}/${n}.jpg`;
  let shots = 0;
  const shot = () => photo('courier', `shot${++shots}`);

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
      (${ids.customer}, 'pkg.customer@example.test', '{"full_name":"Paula Sender"}'),
      (${ids.other}, 'pkg.other@example.test', '{"full_name":"Olive Other"}'),
      (${ids.courier}, 'pkg.courier@example.test', '{"role":"technician","full_name":"Cory Courier"}'),
      (${ids.admin}, null, '{"full_name":"Pkg Admin"}')`;
    await sql`update profiles set role = 'admin' where id = ${ids.admin}`;
    await sql`update technicians set status = 'approved', stripe_account_id = 'acct_c', payouts_ready = true, transport_mode = 'car' where id = ${ids.courier}`;
    const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PAYMENTS).useValue(stripe).compile();
    app = mod.createNestApplication({ rawBody: true });
    await app.init();
    for (const [who, audience] of [['customer', 'customer'], ['other', 'customer'], ['courier', 'technician']] as const) {
      const docs = await request(app.getHttpServer()).get(`/legal/current?audience=${audience}`).expect(200);
      expect((await post(who, '/legal/accept', { documentIds: docs.body.map((d: { id: string }) => d.id) })).status).toBe(201);
    }
  });
  afterAll(async () => {
    await app?.close();
    await sql?.end();
  });

  const parcel = { size: 'small', weightKg: 2 };
  const quote = async (over = {}) => (await post('customer', '/packages/quote', { pickup: PICKUP, dropoff: DROPOFF, ...parcel, ...over }));
  type Over = { speed?: 'express' | 'standard'; tipCents?: number; pinRequired?: boolean; method?: string; direction?: string } & Record<string, unknown>;
  const order = async ({ speed = 'express', tipCents = 300, pinRequired = true, method = 'curb', direction = 'sending', ...rest }: Over = {}) => {
    const q = (await quote()).body;
    const o = q.options.find((x: { speed: string }) => x.speed === speed);
    return post('customer', '/packages', {
      direction, speed, tipCents, pinRequired, ...parcel, category: 'gift', contents: 'A birthday book', declaredValueCents: 4000,
      pickup: { ...PICKUP, address: '1 rue du Port, Québec', place: 'house', method: 'door', name: 'Paula Sender', phone: '(418) 555-0101' },
      dropoff: { ...DROPOFF, address: '20 boul. Test, Québec', place: 'apartment', unit: '4B', method, name: 'Rita Receiver', phone: '418 555 0102', instructions: 'Blue door' },
      expectedTotalCents: o.totalCents + tipCents, sealedConfirmed: true, termsVersion: PACKAGE_TERMS_VERSION, ...rest,
    });
  };
  /** Order, hold the card, ring and accept, and drive to the pickup. */
  const atPickup = async (over: Over = {}) => {
    const r = await order(over);
    expect(r.status).toBe(201);
    const id = r.body.id as string;
    const hold = await post('customer', `/jobs/${id}/payment`);
    stripe.confirm(hold.body.paymentIntentId);
    const sent = await post('customer', `/jobs/${id}/submit`);
    expect(sent.body.dispatch).toBe('rang');
    const offer = (await get('courier', '/technicians/me/offers/current')).body;
    expect((await post('courier', `/offers/${offer.id}/accept`)).status).toBe(201);
    for (const status of ['en_route', 'arrived']) expect((await post('courier', `/jobs/${id}/status`, { status })).status).toBe(201);
    return { id, offer, hold: hold.body };
  };
  const pickUp = async (id: string) => expect((await post('courier', `/packages/${id}/pickup`, { photoPath: shot(), checked: true })).status).toBe(201);

  it('a technician delivers packages only after asking and being approved', async () => {
    const ask = async () => request(app.getHttpServer()).put('/couriers/me').set(await auth('courier')).send({ offers: true, termsVersion: PACKAGE_TERMS_VERSION });
    expect((await ask()).body.message).toContain('licence');
    await sql`insert into technician_documents (technician_id, kind, storage_path) values
      (${ids.courier}, 'drivers_licence', ${ids.courier + '/dl.jpg'}), (${ids.courier}, 'insurance', ${ids.courier + '/ins.pdf'})`;
    expect((await ask()).body).toMatchObject({ offers: true, approved_at: null });
    await sql`update technicians set is_online = true, service_radius_km = 25, last_location_at = now(),
              last_location = extensions.st_setsrid(extensions.st_makepoint(-71.21, 46.815), 4326)::extensions.geography where id = ${ids.courier}`;
    expect((await quote()).body.courierMinutes).toBeNull();
    expect((await get('admin', '/admin/couriers')).body[0]).toMatchObject({ id: ids.courier, delivery_approved_at: null });
    expect((await post('customer', `/admin/couriers/${ids.courier}`, { approve: true })).status).toBe(403);
    expect((await post('admin', `/admin/couriers/${ids.courier}`, { approve: true })).status).toBe(201);
    expect((await quote()).body.courierMinutes).toBeGreaterThan(0);
  });

  it('prices both speeds with Quebec taxes and refuses trips we cannot do', async () => {
    const q = (await quote()).body;
    const [express, standard] = q.options;
    expect(express.deliveryCents - standard.deliveryCents).toBe(400);
    expect(standard.lines.map((l: { code: string }) => l.code)).toEqual(['base', 'distance']);
    expect(standard.taxes.map((t: { name: string }) => t.name)).toEqual(['GST', 'QST']);
    expect((await quote({ dropoff: { ...DROPOFF, lat: 45.5, lng: -73.56 } })).body.message).toBe('That trip is too far for a delivery');
    expect((await quote({ size: 'small', weightKg: 9 })).body.message).toBe('That package is too heavy for this size');
    expect((await quote({ dropoff: PICKUP })).body.message).toBe('Pickup and drop-off are the same place');
    expect((await quote({ dropoff: { lat: 44.7, lng: -73.45, countryCode: 'US' } })).body.message).toBe('We can only deliver within the same country');
    expect((await order({ expectedTotalCents: 100 })).body.code).toBe('PRICE_CHANGED');
    expect((await order({ declaredValueCents: 50_000 })).status).toBe(400);
    expect((await order({ sealedConfirmed: false })).status).toBe(400);
    expect((await order({ photoPath: photo('other', 'x') })).status).toBe(400);
  });

  it('delivers with a code: right charge, tip in full to the courier, private details stay private', async () => {
    const { id, offer, hold } = await atPickup();
    // what the ringing courier saw: enough to decide, nobody's name, phone or unit
    expect(offer).toMatchObject({ kind: 'package', package: { size: 'small', dropoff_method: 'curb', tip_cents: 300 } });
    expect(JSON.stringify(offer)).not.toMatch(/Rita|0102|4B|Blue door|Paula/);
    // the hold covers the possible trip back
    expect(hold.returnHold).toBeGreaterThan(0);
    const mine = (await get('customer', `/packages/${id}`)).body;
    expect(mine).toMatchObject({ stage: 'at_pickup', dropoff: { name: 'Rita Receiver', phone: '+14185550102', unit: '4B' }, courier: { name: 'Cory' } });
    expect(mine.pin).toMatch(/^\d{4}$/);
    expect(hold.total).toBe(mine.totalCents + hold.returnHold);
    // ...and is exactly what the review screen worked out
    const shown = (await quote()).body.options[0];
    expect(hold.total).toBe(Math.max(shown.totalCents + 300, shown.returnTotalCents));
    const theirs = (await get('courier', `/packages/${id}`)).body;
    expect(theirs).toMatchObject({ view: 'courier', pinRequired: true, dropoff: { phone: '+14185550102' } });
    expect(theirs.pin).toBeUndefined();
    expect(JSON.stringify(theirs)).not.toContain('/track/');
    expect((await get('other', `/packages/${id}`)).status).toBe(404);

    // steps can't be skipped
    expect((await post('courier', `/jobs/${id}/status`, { status: 'in_progress' })).status).toBe(403);
    expect((await post('courier', `/packages/${id}/deliver`, { pin: mine.pin })).status).toBe(409);
    await pickUp(id);
    expect((await post('customer', `/jobs/${id}/cancel`)).status).toBe(409);
    expect((await post('courier', `/packages/${id}/deliver`, { pin: mine.pin })).status).toBe(409);
    expect((await post('courier', `/packages/${id}/at-dropoff`)).body.stage).toBe('at_dropoff');

    // five wrong codes lock it; the customer makes a new one
    const wrong = mine.pin === '0000' ? '1111' : '0000';
    for (let i = 0; i < 5; i++) expect((await post('courier', `/packages/${id}/deliver`, { pin: wrong })).status).toBe(400);
    expect((await post('courier', `/packages/${id}/deliver`, { pin: mine.pin })).status).toBe(429);
    const fresh = (await post('customer', `/packages/${id}/new-pin`)).body.pin;
    expect(fresh).not.toBe(mine.pin);
    const done = await post('courier', `/packages/${id}/deliver`, { pin: fresh, lat: DROPOFF.lat, lng: DROPOFF.lng });
    expect(done.body).toMatchObject({ stage: 'delivered', outcome: 'delivered', pinConfirmed: true });
    // contacts disappear for the courier once it's over
    expect(done.body.dropoff).toMatchObject({ name: null, phone: null, unit: null, instructions: null });

    const [inv] = await sql`select * from invoices where job_id = ${id}`;
    expect(inv).toMatchObject({ subtotal_cents: mine.deliveryCents, tip_cents: 300, total_cents: mine.totalCents });
    expect(inv!.technician_payout_cents).toBe(Math.round(mine.deliveryCents * 0.7) + 300);
    expect(inv!.bill_to.address).toBeUndefined();
    expect(stripe.ops('capture').at(-1)).toMatchObject({ amount: mine.totalCents });
    expect(stripe.ops('transfer').at(-1)).toMatchObject({ amount: inv!.technician_payout_cents });
    expect((await sql`select status from jobs where id = ${id}`)[0]!.status).toBe('paid');
    expect((await sql`select finish_distance_m from package_deliveries where job_id = ${id}`)[0]!.finish_distance_m).toBe(0);
    expect((await post('customer', `/jobs/${id}/review`, { rating: 5 })).status).toBe(201);
  });

  it('a failed delivery goes back: the trip back is charged, the tip is not', async () => {
    const { id, hold } = await atPickup({ method: 'door', pinRequired: false });
    const mine = (await get('customer', `/packages/${id}`)).body;
    expect(mine.pin).toBeNull();
    await pickUp(id);
    await post('courier', `/packages/${id}/at-dropoff`);
    // meeting someone at the door without a code needs a photo and a name
    expect((await post('courier', `/packages/${id}/deliver`, { receivedBy: 'Rita' })).status).toBe(400);
    expect((await post('courier', `/packages/${id}/deliver`, { photoPath: shot() })).status).toBe(400);
    expect((await post('courier', `/packages/${id}/returned`, { photoPath: shot() })).status).toBe(409);
    expect((await post('courier', `/packages/${id}/fail`, { reason: 'nobody_there' })).body.message).toContain('wait');
    await sql`update package_deliveries set at_dropoff_at = now() - interval '6 minutes' where job_id = ${id}`;
    const back = (await post('courier', `/packages/${id}/fail`, { reason: 'nobody_there' })).body;
    expect(back).toMatchObject({ stage: 'returning', payoutCents: Math.round((mine.deliveryCents + mine.returnFeeCents) * 0.7) });
    expect((await post('courier', `/packages/${id}/returned`, { photoPath: shot() })).body).toMatchObject({ stage: 'returned', outcome: 'returned' });
    const [inv] = await sql`select * from invoices where job_id = ${id}`;
    expect(inv).toMatchObject({ subtotal_cents: mine.deliveryCents + mine.returnFeeCents, tip_cents: 0 });
    expect(inv!.lines).toHaveLength(2);
    expect(inv!.technician_payout_cents).toBe(back.payoutCents);
    // never more than what was held
    expect(inv!.total_cents).toBeLessThanOrEqual(hold.total);
    expect((stripe.ops('capture').at(-1)!.amount as number | undefined) ?? hold.total).toBe(inv!.total_cents);
  });

  it('leave at the door: the customer can switch mid-trip, and a photo is the proof', async () => {
    const { id } = await atPickup();
    await pickUp(id);
    expect((await post('customer', `/packages/${id}/leave-at-door`)).body).toMatchObject({ pin: null, dropoff: { method: 'leave' } });
    await post('courier', `/packages/${id}/at-dropoff`);
    expect((await post('courier', `/packages/${id}/fail`, { reason: 'nobody_there' })).status).toBe(409);
    expect((await post('courier', `/packages/${id}/deliver`, { photoPath: photo('customer', 'fake') })).status).toBe(400);
    expect((await post('courier', `/packages/${id}/deliver`, { photoPath: shot() })).body.outcome).toBe('delivered');
    const refund = await post('customer', `/jobs/${id}/disputes`, { reason: 'not_received', details: 'It is not at my door' });
    expect(refund.status).toBe(201);
    expect((await get('admin', '/admin/packages?view=attention')).body.map((p: { id: string }) => p.id)).toContain(id);
    // a full refund takes the whole payout back, tip included
    const [inv] = await sql`select total_cents, technician_payout_cents from invoices where job_id = ${id}`;
    const res = await post('admin', `/admin/disputes/${refund.body.id}/resolve`, { outcome: 'refund_full', note: 'Lost' });
    expect(res.body.refund_status).toBe('done');
    expect(stripe.ops('refund').at(-1)).toMatchObject({ amount: inv!.total_cents });
    expect(stripe.ops('reverseTransfer').at(-1)).toMatchObject({ amount: inv!.technician_payout_cents });
  });

  it('a courier who refuses a package at the pickup ends it, and nothing is charged', async () => {
    const { id } = await atPickup();
    const captures = stripe.ops('capture').length;
    expect((await post('courier', `/packages/${id}/refuse`, { reason: 'other' })).status).toBe(400);
    expect((await post('courier', `/packages/${id}/refuse`, { reason: 'prohibited' })).body.stage).toBe('cancelled');
    expect((await get('customer', `/packages/${id}`)).body).toMatchObject({ cancelledByCourier: true, cancelReason: 'prohibited', paymentStatus: 'released' });
    expect(stripe.ops('capture')).toHaveLength(captures);
  });

  it('the live link shows the receiver their code, and nothing else private', async () => {
    const { id } = await atPickup();
    const mine = (await get('customer', `/packages/${id}`)).body;
    const path = new URL(mine.trackingUrl).pathname;
    const page = await request(app.getHttpServer()).get(`${path}?lang=fr`).expect(200);
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.text).toContain(mine.pin);
    expect(page.text).toContain('Livreur au point de cueillette');
    expect(page.text).not.toMatch(/5550102|boul\. Test|rue du Port|Sender<|Receiver/);
    await request(app.getHttpServer()).get(`/track/${'a'.repeat(32)}`).expect(404);
    await post('admin', `/admin/packages/${id}/close`, { outcome: 'cancelled', note: 'Test over' });
    expect((await request(app.getHttpServer()).get(path).expect(200)).text).not.toContain(mine.pin);
    // when the customer is the one receiving, the other person must not get the code
    const r = await atPickup({ direction: 'receiving' });
    const theirs = (await get('customer', `/packages/${r.id}`)).body;
    expect((await request(app.getHttpServer()).get(new URL(theirs.trackingUrl).pathname)).text).not.toContain(theirs.pin);
    await post('customer', `/jobs/${r.id}/cancel`);
  });

  it('admins set prices and can pause deliveries; details are erased with the account', async () => {
    const setup = (await get('admin', '/admin/package-setup')).body;
    const put = async (path: string, body: object) => request(app.getHttpServer()).put(path).set(await auth('admin')).send(body);
    const country = setup.rates.find((r: { kind: string; country_code: string }) => r.kind === 'country' && r.country_code === 'CA');
    const rate = { isActive: true, baseCents: 1200, includedKm: 3, perKmCents: 110, mediumCents: 300, largeCents: 700, expressCents: 400, returnPercent: 50, maxKm: 40, maxValueCents: 10000 };
    expect((await put(`/admin/package-rates/${country.market_id}`, rate)).status).toBe(200);
    expect((await quote()).body.options[1].lines[0].amount_cents).toBe(1200);
    await put('/admin/package-setup', { enabled: false, waitMinutes: 5, standardHours: 3 });
    expect((await quote()).status).toBe(409);
    await put('/admin/package-setup', { enabled: true, waitMinutes: 5, standardHours: 3 });
    await sql`update profiles set deleted_at = now() where id = ${ids.customer}`;
    const left = await sql`select 1 from package_deliveries d join jobs j on j.id = d.job_id where j.customer_id = ${ids.customer} and d.dropoff_name <> '-'`;
    expect(left).toHaveLength(0);
  });
});
