/**
 * API integration test against a real Postgres with migrations applied (TEST_DATABASE_URL).
 * Covers sign-in check, roles, customer-pick flow, ringing accept, job progress and permission checks.
 */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const SECRET = 'test-secret-at-least-32-characters-long!!';

const ids = {
  customer: '00000000-0000-4000-8000-0000000000c1',
  other: '00000000-0000-4000-8000-0000000000c2',
  tech: '00000000-0000-4000-8000-0000000000a1',
  pending: '00000000-0000-4000-8000-0000000000a2',
  admin: '00000000-0000-4000-8000-0000000000ad',
};
const token = (sub: string) =>
  new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setAudience('authenticated')
    .setExpirationTime('5m').sign(new TextEncoder().encode(SECRET));

describe.skipIf(!url)('API', () => {
  let app: INestApplication;
  let sql: import('@eze/db').Sql;
  const auth = async (who: keyof typeof ids) => ({ Authorization: `Bearer ${await token(ids[who])}` });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SUPABASE_JWT_SECRET = SECRET;
    delete process.env.SUPABASE_URL;
    const { AppModule } = await import('../src/app.module.js');
    const { createSql } = await import('@eze/db');
    sql = createSql(url, { max: 2, onnotice: () => {} });
    await sql`insert into auth.users (id, raw_user_meta_data) values
      (${ids.customer}, '{"full_name":"Casey"}'), (${ids.other}, '{"full_name":"Other"}'),
      (${ids.tech}, '{"role":"technician","full_name":"Alex Tech"}'),
      (${ids.pending}, '{"role":"technician","full_name":"Pat Pending"}'),
      (${ids.admin}, '{"full_name":"Admin"}')`;
    await sql`update profiles set role = 'admin' where id = ${ids.admin}`;
    await sql`insert into technician_skills (technician_id, skill_id, proficiency)
              select ${ids.tech}::uuid, id, 3 from skills where slug in ('wifi', 'routers', 'windows')`;
    await sql`update technicians set offers_remote = true where id = ${ids.tech}`;

    const { AI_TRIAGE } = await import('../src/common/tokens.js');
    // Fake AI: no network calls in tests. It echoes what it was given so the test can check the wiring.
    const fakeAi = {
      calls: [] as { description: string; services: { slug: string }[]; city: string | null }[],
      async triage(input: { description: string; services: { slug: string }[]; city: string | null }) {
        fakeAi.calls.push(input);
        if (input.description.includes('smoke')) {
          return { result: { summary: 'Laptop smells of smoke.', self_help_steps: [], service_slug: 'not-a-real-service', delivery_mode: 'remote' as const, safety_warning: 'Unplug it and stop using it.' }, usage: { model: 'fake', inputTokens: 10, outputTokens: 5 } };
        }
        return {
          result: { summary: 'Wi-Fi keeps dropping in the bedroom.', self_help_steps: ['Restart the router', 'Move the router higher', 'Forget and rejoin the network', 'Update the router', 'Fifth step is cut'],
                    service_slug: 'wifi-setup', delivery_mode: 'remote' as const, safety_warning: null },
          usage: { model: 'fake', inputTokens: 100, outputTokens: 50 },
        };
      },
    };
    (globalThis as { fakeAi?: typeof fakeAi }).fakeAi = fakeAi;
    const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AI_TRIAGE).useValue(fakeAi).compile();
    app = mod.createNestApplication();
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await sql?.end();
  });

  const service = async (slug: string) => (await sql<{ id: string }[]>`select id from services where slug = ${slug}`)[0]!.id;

  it('health and the price list are public, everything else needs a valid token', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
    const windowsIn = async (q: string) => {
      const r = await request(app.getHttpServer()).get(`/catalog?${q}`).expect(200);
      const svc = r.body.categories.flatMap((c: { services: { slug: string }[] }) => c.services).find((x: { slug: string }) => x.slug === 'windows-install');
      return { market: r.body.market?.name ?? null, svc };
    };
    expect(await windowsIn('lat=45.4215&lng=-75.6972&country=CA')).toMatchObject({ market: 'Ottawa', svc: { priceCents: 9900, currency: 'cad', deliveryModes: ['onsite', 'remote'] } });
    expect(await windowsIn('lat=45.48&lng=-75.72&country=CA')).toMatchObject({ market: 'Gatineau', svc: { priceCents: 9900 } });
    expect(await windowsIn('lat=34.05&lng=-118.25&country=US')).toMatchObject({ market: 'Los Angeles', svc: { priceCents: 12900, currency: 'usd' } });
    expect(await windowsIn('lat=48.85&lng=2.35&country=FR')).toEqual({ market: null, svc: undefined });
    await request(app.getHttpServer()).get('/catalog').expect(400);
    await request(app.getHttpServer()).post('/jobs').send({}).expect(401);
    await request(app.getHttpServer()).post('/jobs').set({ Authorization: 'Bearer nonsense' }).send({}).expect(401);
  });

  const acceptTerms = async (who: keyof typeof ids, audience: 'customer' | 'technician') => {
    const docs = await request(app.getHttpServer()).get(`/legal/current?audience=${audience}`).expect(200);
    expect(docs.body.map((d: { kind: string }) => d.kind).sort()).toEqual(['privacy', audience === 'technician' ? 'terms_technician' : 'terms_customer']);
    await request(app.getHttpServer()).post('/legal/accept').set(await auth(who))
      .send({ documentIds: docs.body.map((d: { id: string }) => d.id) }).expect(201);
  };

  it('customers and technicians must accept the terms and privacy policy first', async () => {
    const s = app.getHttpServer();
    const r = await request(s).post('/jobs').set(await auth('customer'))
      .send({ serviceId: await service('wifi-setup'), lat: 45.5019, lng: -73.5674 }).expect(403);
    expect(r.body.code).toBe('TERMS_REQUIRED');
    expect((await request(s).post('/technicians/me/online').set(await auth('pending')).send({ online: true }).expect(403)).body.code).toBe('TERMS_REQUIRED');
    // customer terms don't count for technicians
    await acceptTerms('customer', 'customer');
    expect((await request(s).get('/legal/status').set(await auth('customer')).expect(200)).body).toEqual({ accepted: true });
    await acceptTerms('other', 'customer');
    await acceptTerms('tech', 'technician');
    await acceptTerms('pending', 'technician');
  });

  it('a pending technician cannot go online; admin approves them', async () => {
    await request(app.getHttpServer()).post('/technicians/me/online').set(await auth('pending')).send({ online: true }).expect(409);
    await request(app.getHttpServer()).post(`/technicians/${ids.pending}/approve`).set(await auth('customer')).expect(403);
    // approval needs the required documents (photo ID + police check)
    await request(app.getHttpServer()).post(`/technicians/${ids.tech}/approve`).set(await auth('admin')).expect(409);
    await sql`insert into technician_documents (technician_id, kind, storage_path) values
      (${ids.tech}, 'government_id', ${ids.tech + '/id.jpg'}), (${ids.tech}, 'police_check', ${ids.tech + '/police.pdf'})`;
    // ...and the selfie (profile photo)
    expect((await request(app.getHttpServer()).post(`/technicians/${ids.tech}/approve`).set(await auth('admin')).expect(409)).body.message).toContain('selfie');
    await sql`update profiles set avatar_url = 'https://example.test/storage/v1/object/public/avatars/tech/selfie.jpg' where id = ${ids.tech}`;
    await request(app.getHttpServer()).post(`/technicians/${ids.tech}/approve`).set(await auth('admin')).expect(201);
  });

  it('customer-pick flow: create, submit, see candidates, pick, tech accepts, job completes', async () => {
    const s = app.getHttpServer();
    await request(s).post('/technicians/me/online').set(await auth('tech')).send({ online: true }).expect(201);
    await request(s).post('/technicians/me/location').set(await auth('tech')).send({ lat: 45.503, lng: -73.567 }).expect(201);

    const wifi = await service('wifi-setup');
    // technicians can't create jobs
    await request(s).post('/jobs').set(await auth('tech')).send({ serviceId: wifi, lat: 0, lng: 0 }).expect(403);
    await request(s).post('/jobs').set(await auth('customer')).send({ title: 'no' }).expect(400);
    // on-site needs an address; Wi-Fi setup isn't offered remotely; the app can't set its own price
    await request(s).post('/jobs').set(await auth('customer')).send({ serviceId: wifi }).expect(400);
    await request(s).post('/jobs').set(await auth('customer')).send({ serviceId: wifi, deliveryMode: 'remote', lat: 45.5, lng: -73.56 }).expect(400);
    // nowhere Eze-Tech operates yet
    await request(s).post('/jobs').set(await auth('customer')).send({ serviceId: wifi, lat: 48.85, lng: 2.35, countryCode: 'FR' }).expect(400);

    const created = await request(s).post('/jobs').set(await auth('customer'))
      .send({ serviceId: wifi, description: 'Wi-Fi drops every hour', lat: 45.5019, lng: -73.5674, matchMode: 'customer_pick', priceCents: 1 })
      .expect(201);
    const jobId: string = created.body.id;
    expect(created.body).toMatchObject({ status: 'draft', price_cents: 9900, delivery_mode: 'onsite', title: 'Wi-Fi setup or dead-zone fix' });

    // another customer can't see it
    await request(s).get(`/jobs/${jobId}`).set(await auth('other')).expect(404);

    const submitted = await request(s).post(`/jobs/${jobId}/submit`).set(await auth('customer')).expect(201);
    expect(submitted.body).toMatchObject({ dispatch: 'customer_picks', job: { status: 'searching' } });

    const cands = await request(s).get(`/jobs/${jobId}/candidates`).set(await auth('customer')).expect(200);
    expect(cands.body).toHaveLength(1);
    expect(cands.body[0]).toMatchObject({ technicianId: ids.tech, name: 'Alex Tech', priceCents: 9900 });
    expect(cands.body[0].etaMinutes).toBeGreaterThan(0);

    const picked = await request(s).post(`/jobs/${jobId}/pick`).set(await auth('customer')).send({ technicianId: ids.tech }).expect(201);
    const current = await request(s).get('/technicians/me/offers/current').set(await auth('tech')).expect(200);
    expect(current.body.id).toBe(picked.body.offerId);
    expect(current.body).toMatchObject({ price_cents: 9900, payout_cents: 6930 }); // tech sees their 70%

    // the customer can't accept on the tech's behalf
    await request(s).post(`/offers/${picked.body.offerId}/accept`).set(await auth('customer')).expect(403);
    await request(s).post(`/offers/${picked.body.offerId}/accept`).set(await auth('tech')).expect(201);
    await request(s).post(`/offers/${picked.body.offerId}/accept`).set(await auth('tech')).expect(409);

    // The technician's job screen has what they need; the customer sees who is coming and how far away they are.
    const active = await request(s).get('/technicians/me/jobs/active').set(await auth('tech')).expect(200);
    expect(active.body).toMatchObject({ id: jobId, status: 'accepted', customer_first_name: 'Casey', payout_cents: 6930, delivery_mode: 'onsite' });
    expect(active.body.lat).toBeCloseTo(45.5019, 3);
    const track = await request(s).get(`/jobs/${jobId}/tracking`).set(await auth('customer')).expect(200);
    expect(track.body.technician).toMatchObject({ id: ids.tech, name: 'Alex', ratingAvg: null, ratingCount: 0 });
    expect(track.body.live.distanceKm).toBeGreaterThan(0);
    expect(track.body.live.etaMinutes).toBeGreaterThanOrEqual(5);
    await request(s).get(`/jobs/${jobId}/tracking`).set(await auth('other')).expect(404);
    // on-site jobs can't skip the visit
    await request(s).post(`/jobs/${jobId}/status`).set(await auth('tech')).send({ status: 'in_progress' }).expect(403);
    // nobody can rate before the job is done
    await request(s).post(`/jobs/${jobId}/review`).set(await auth('customer')).send({ rating: 5 }).expect(409);

    for (const status of ['en_route', 'arrived', 'in_progress', 'pending_completion']) {
      const r = await request(s).post(`/jobs/${jobId}/status`).set(await auth('tech')).send({ status }).expect(201);
      expect(r.body.status).toBe(status);
    }
    // the tech can't mark it completed; only the customer confirms
    await request(s).post(`/jobs/${jobId}/status`).set(await auth('tech')).send({ status: 'completed' }).expect(403);
    const done = await request(s).post(`/jobs/${jobId}/status`).set(await auth('customer')).send({ status: 'completed' }).expect(201);
    expect(done.body.status).toBe('completed');
    // location sharing stops once the technician has arrived
    expect((await request(s).get(`/jobs/${jobId}/tracking`).set(await auth('customer')).expect(200)).body.live).toBeNull();

    // The customer rates the technician once; the rating shows up on the technician's profile and history.
    await request(s).post(`/jobs/${jobId}/review`).set(await auth('customer')).send({ rating: 6 }).expect(400);
    const rated = await request(s).post(`/jobs/${jobId}/review`).set(await auth('customer')).send({ rating: 5, comment: 'Fast and friendly' }).expect(201);
    expect(rated.body.has_review).toBe(true);
    await request(s).post(`/jobs/${jobId}/review`).set(await auth('customer')).send({ rating: 1 }).expect(409);
    expect((await request(s).get(`/jobs/${jobId}/tracking`).set(await auth('customer')).expect(200)).body.technician).toMatchObject({ ratingAvg: 5, ratingCount: 1, jobsCompleted: 1 });
    expect((await request(s).get('/technicians/me/jobs/history').set(await auth('tech')).expect(200)).body)
      .toEqual([expect.objectContaining({ id: jobId, payout_cents: 6930, rating: 5 })]);
    expect((await request(s).get('/technicians/me/jobs/active').set(await auth('tech')).expect(200)).body).toEqual({});

    // The invoice is ready right away: Montreal is in Quebec, so GST 5% + QST 9.975% on the $99 flat price.
    const inv = await request(s).get(`/jobs/${jobId}/invoice`).set(await auth('customer')).expect(200);
    expect(inv.body).toMatchObject({ subtotal_cents: 9900, tax_total_cents: 1483, total_cents: 11383, currency: 'cad' });
    expect(inv.body.tax_lines.map((t: { name: string }) => t.name)).toEqual(['GST', 'QST']);
    expect(inv.body.technician_payout_cents).toBeUndefined(); // the split is internal
    const adminView = await request(s).get(`/jobs/${jobId}/invoice`).set(await auth('admin')).expect(200);
    expect(adminView.body).toMatchObject({ technician_payout_cents: 6930, platform_fee_cents: 2970 });
    const html = await request(s).get(`/invoices/${inv.body.id}/html`).set(await auth('customer')).expect(200);
    expect(html.headers['content-type']).toContain('text/html');
    expect(html.text).toContain(inv.body.number);
    expect(html.text).toContain('$113.83');
    const htmlFr = await request(s).get(`/invoices/${inv.body.id}/html?lang=fr`).set(await auth('customer')).expect(200);
    expect(htmlFr.text).toContain('Facture');
    expect(htmlFr.text).toContain('TVQ');
    expect(htmlFr.text.replace(/\s/g, ' ')).toContain('113,83 $');
    await request(s).get(`/invoices/${inv.body.id}/html`).set(await auth('other')).expect(404);
    expect((await request(s).get('/invoices').set(await auth('customer')).expect(200)).body).toHaveLength(1);
  });

  it('auto-match rings the best tech immediately', async () => {
    const s = app.getHttpServer();
    const created = await request(s).post('/jobs').set(await auth('other'))
      .send({ serviceId: await service('router-config'), lat: 45.5019, lng: -73.5674, matchMode: 'auto' }).expect(201);
    const r = await request(s).post(`/jobs/${created.body.id}/submit`).set(await auth('other')).expect(201);
    expect(r.body).toMatchObject({ dispatch: 'rang', job: { status: 'offered' } });
    const cancelled = await request(s).post(`/jobs/${created.body.id}/cancel`).set(await auth('other')).send({ reason: 'fixed it' }).expect(201);
    expect(cancelled.body.status).toBe('cancelled');
    const current = await request(s).get('/technicians/me/offers/current').set(await auth('tech')).expect(200);
    expect(current.body).toEqual({});
  });

  it("a technician who can't do the job hands it back; it goes back to searching for the next technician", async () => {
    const s = app.getHttpServer();
    const [{ id: jobId }] = await sql<{ id: string }[]>`
      insert into jobs (customer_id, title, location, status, match_mode, assigned_technician_id, price_cents, currency)
      values (${ids.customer}, 'Hand-back test', 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'searching', 'customer_pick', null, 9900, 'cad')
      returning id`;
    await sql`insert into job_offers (job_id, technician_id, status, expires_at, rank) values (${jobId}, ${ids.tech}, 'accepted', now(), 1)`;
    await sql`update jobs set status = 'offered' where id = ${jobId}`;
    await sql`update jobs set status = 'accepted', assigned_technician_id = ${ids.tech} where id = ${jobId}`;
    const [{ jobs_cancelled_by_tech: before }] = await sql<{ jobs_cancelled_by_tech: number }[]>`select jobs_cancelled_by_tech from technicians where id = ${ids.tech}`;

    // The review window shows on the technician's job; the tech can message the customer right away.
    const active = await request(s).get('/technicians/me/jobs/active').set(await auth('tech')).expect(200);
    expect(new Date(active.body.review_until).getTime()).toBeGreaterThan(Date.now());
    await request(s).post(`/jobs/${jobId}/messages`).set(await auth('tech')).send({ body: 'Which printer model is it?' }).expect(201);

    // Only the assigned technician can hand it back; "other" needs a reason.
    await request(s).post(`/technicians/me/jobs/${jobId}/hand-back`).set(await auth('customer')).send({ reason: 'cant_fix' }).expect(403);
    await request(s).post(`/technicians/me/jobs/${jobId}/hand-back`).set(await auth('tech')).send({ reason: 'other' }).expect(400);
    const r = await request(s).post(`/technicians/me/jobs/${jobId}/hand-back`).set(await auth('tech')).send({ reason: 'not_my_skills' }).expect(201);
    expect(r.body).toEqual({ handedBack: true, countedAsCancel: false });

    const job = await request(s).get(`/jobs/${jobId}`).set(await auth('customer')).expect(200);
    expect(job.body).toMatchObject({ status: 'searching', assigned_technician_id: null, handback_count: 1 });
    const [{ jobs_cancelled_by_tech: after }] = await sql<{ jobs_cancelled_by_tech: number }[]>`select jobs_cancelled_by_tech from technicians where id = ${ids.tech}`;
    expect(after).toBe(before); // inside the review window: no penalty
    // The same technician isn't offered the job again, and can't hand it back twice.
    const cands = await request(s).get(`/jobs/${jobId}/candidates`).set(await auth('customer')).expect(200);
    expect(cands.body.map((c: { technicianId: string }) => c.technicianId)).not.toContain(ids.tech);
    await request(s).post(`/technicians/me/jobs/${jobId}/hand-back`).set(await auth('tech')).send({ reason: 'cant_fix' }).expect(404);
    const [hb] = await sql`select reason, within_review, from_status from job_handbacks where job_id = ${jobId}`;
    expect(hb).toMatchObject({ reason: 'not_my_skills', within_review: true, from_status: 'accepted' });

    // After the review window it counts as a cancellation; once the work has started it can't be handed back.
    const [{ id: job2 }] = await sql<{ id: string }[]>`
      insert into jobs (customer_id, title, location, status, match_mode, price_cents, currency)
      values (${ids.customer}, 'Hand-back late', 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'searching', 'customer_pick', 9900, 'cad') returning id`;
    await sql`update jobs set status = 'offered' where id = ${job2}`;
    await sql`update jobs set status = 'accepted', assigned_technician_id = ${ids.tech} where id = ${job2}`;
    await sql`update jobs set status = 'en_route', accepted_at = now() - interval '30 minutes' where id = ${job2}`;
    const late = await request(s).post(`/technicians/me/jobs/${job2}/hand-back`).set(await auth('tech')).send({ reason: 'cant_get_there' }).expect(201);
    expect(late.body.countedAsCancel).toBe(true);
    const [{ jobs_cancelled_by_tech: after2 }] = await sql<{ jobs_cancelled_by_tech: number }[]>`select jobs_cancelled_by_tech from technicians where id = ${ids.tech}`;
    expect(after2).toBe(before + 1);
    await sql`update jobs set status = 'offered' where id = ${job2}`;
    await sql`update jobs set status = 'accepted', assigned_technician_id = ${ids.tech} where id = ${job2}`;
    await sql`update jobs set status = 'en_route' where id = ${job2}`;
    await sql`update jobs set status = 'arrived' where id = ${job2}`;
    await sql`update jobs set status = 'in_progress' where id = ${job2}`;
    await request(s).post(`/technicians/me/jobs/${job2}/hand-back`).set(await auth('tech')).send({ reason: 'cant_fix' }).expect(409);
    await sql`update jobs set status = 'cancelled' where id in (${jobId}, ${job2})`;
  });

  it('a traveller in LA gets LA prices; on-site needs a local tech, remote reaches a tech anywhere', async () => {
    const s = app.getHttpServer();
    const la = { lat: 34.05, lng: -118.25, countryCode: 'US' };
    // On site in LA: our only tech is in Montreal, so nobody local is available.
    const onsite = await request(s).post('/jobs').set(await auth('other'))
      .send({ serviceId: await service('windows-install'), deliveryMode: 'onsite', matchMode: 'customer_pick', ...la }).expect(201);
    expect(onsite.body).toMatchObject({ price_cents: 12900, currency: 'usd' });
    await request(s).post(`/jobs/${onsite.body.id}/submit`).set(await auth('other')).expect(201);
    expect((await request(s).get(`/jobs/${onsite.body.id}/candidates`).set(await auth('other')).expect(200)).body).toEqual([]);
    await request(s).post(`/jobs/${onsite.body.id}/cancel`).set(await auth('other')).send({}).expect(201);

    // Remote from LA: the tech (now "in Vancouver") offers remote help, so they can take it.
    await request(s).post('/technicians/me/location').set(await auth('tech')).send({ lat: 49.28, lng: -123.12 }).expect(201);
    const created = await request(s).post('/jobs').set(await auth('other'))
      .send({ serviceId: await service('windows-install'), deliveryMode: 'remote', matchMode: 'customer_pick', ...la }).expect(201);
    expect(created.body).toMatchObject({ delivery_mode: 'remote', price_cents: 12900, currency: 'usd' });
    await request(s).post(`/jobs/${created.body.id}/submit`).set(await auth('other')).expect(201);
    const cands = await request(s).get(`/jobs/${created.body.id}/candidates`).set(await auth('other')).expect(200);
    expect(cands.body).toEqual([expect.objectContaining({ technicianId: ids.tech, etaMinutes: 0, distanceKm: null, priceCents: 12900 })]);

    // Remote jobs skip the drive: accepted goes straight to work, and no location is shared.
    const picked = await request(s).post(`/jobs/${created.body.id}/pick`).set(await auth('other')).send({ technicianId: ids.tech }).expect(201);
    await request(s).post(`/offers/${picked.body.offerId}/accept`).set(await auth('tech')).expect(201);
    expect((await request(s).get(`/jobs/${created.body.id}/tracking`).set(await auth('other')).expect(200)).body.live).toBeNull();
    await request(s).post(`/jobs/${created.body.id}/status`).set(await auth('tech')).send({ status: 'en_route' }).expect(403);
    await request(s).post(`/jobs/${created.body.id}/status`).set(await auth('tech')).send({ status: 'in_progress' }).expect(201);
    await request(s).post(`/jobs/${created.body.id}/status`).set(await auth('tech')).send({ status: 'pending_completion' }).expect(201);
    await request(s).post(`/jobs/${created.body.id}/status`).set(await auth('other')).send({ status: 'completed' }).expect(201);
  });

  it('phones register for push; a token follows whoever signed in last; customers cannot register as the technician app', async () => {
    const s = app.getHttpServer();
    const tok = 'ExponentPushToken[abcdefghij123]';
    await request(s).post('/devices').set(await auth('customer')).send({ token: tok, platform: 'ios', app: 'customer' }).expect(201);
    await request(s).post('/devices').set(await auth('other')).send({ token: tok, platform: 'ios', app: 'customer' }).expect(201);
    expect((await sql`select user_id from device_tokens where token = ${tok}`)[0]!.user_id).toBe(ids.other);
    expect((await request(s).post('/devices').set(await auth('customer')).send({ token: 'ExponentPushToken[zzzzzzzzzz]', platform: 'android', app: 'technician' }).expect(201)).body).toEqual({ registered: false });
    await request(s).post('/devices').set(await auth('tech')).send({ token: 'ExponentPushToken[techtoken01]', platform: 'android', app: 'technician', ringCapable: true }).expect(201);
    await request(s).delete(`/devices/${encodeURIComponent(tok)}`).set(await auth('other')).expect(200);
    expect(await sql`select 1 from device_tokens where token = ${tok}`).toHaveLength(0);
  });

  it('business accounts: contacts request support for the company and the invoice is addressed to it', async () => {
    const s = app.getHttpServer();
    const org = await request(s).post('/organizations').set(await auth('customer'))
      .send({ legalName: 'Acme Dental Inc.', billingEmail: 'ap@acme.test', gstNumber: '123456789RT0001' });
    expect(org.status, JSON.stringify(org.body)).toBe(201);
    // add an existing user as a contact, and invite someone who hasn't signed up yet
    await sql`update profiles set email = 'other@test.ca' where id = ${ids.other}`;
    const c1 = await request(s).post(`/organizations/${org.body.id}/contacts`).set(await auth('customer')).send({ email: 'other@test.ca', jobTitle: 'Office manager' });
    expect(c1.status, JSON.stringify(c1.body)).toBe(201);
    expect(c1.body).toEqual({ added: true, invited: false });
    expect((await request(s).post(`/organizations/${org.body.id}/contacts`).set(await auth('customer')).send({ email: 'new@acme.test' }).expect(201)).body).toEqual({ added: false, invited: true });
    // only owners manage contacts
    await request(s).post(`/organizations/${org.body.id}/contacts`).set(await auth('other')).send({ email: 'x@y.z' }).expect(404);

    const job = await request(s).post('/jobs').set(await auth('other'))
      .send({ serviceId: await service('router-config'), lat: 45.4215, lng: -73.5674 + 0.001, organizationId: org.body.id, countryCode: 'CA' });
    expect(job.status, JSON.stringify(job.body)).toBe(201);
    await sql`update jobs set status = 'searching' where id = ${job.body.id}`;
    await sql`update jobs set status = 'offered' where id = ${job.body.id}`;
    await sql`update jobs set status = 'accepted', assigned_technician_id = ${ids.tech} where id = ${job.body.id}`;
    for (const st of ['en_route', 'arrived', 'in_progress', 'pending_completion', 'completed']) await sql`update jobs set status = ${st}::job_status where id = ${job.body.id}`;
    // the business owner can see the contact's invoice; it is billed to the business
    const inv = await request(s).get(`/jobs/${job.body.id}/invoice`).set(await auth('customer')).expect(200);
    expect(inv.body.bill_to).toMatchObject({ name: 'Acme Dental Inc.', contact: 'Other', email: 'ap@acme.test', gst_number: '123456789RT0001' });

    // a stranger can't request support for the business
    await request(s).post('/jobs').set(await auth('admin'))
      .send({ serviceId: await service('router-config'), lat: 45.5, lng: -73.56, organizationId: org.body.id }).expect(403);
  });

  it('technician sign-up: profile, skills and ID, submit for review, admin rejects then approves', async () => {
    const s = app.getHttpServer();
    const skills = (await request(s).get('/skills').expect(200)).body as { slug: string; skills: { id: string; slug: string }[] }[];
    const skill = (slug: string) => skills.flatMap((c) => c.skills).find((x) => x.slug === slug)!.id;
    expect(skills.find((c) => c.slug === 'networking')!.skills.map((x) => x.slug).sort()).toEqual(['routers', 'wifi']);

    // nothing filled in yet: submitting says what's missing
    await sql`update profiles set full_name = null where id = ${ids.pending}`;
    const empty = await request(s).post('/technicians/me/submit').set(await auth('pending')).expect(400);
    expect(empty.body.message).toContain('at least one skill');
    expect(empty.body.message).not.toContain('police'); // documents can come later
    expect(empty.body.message).toContain('18 or older');

    await request(s).put('/technicians/me/profile').set(await auth('pending'))
      .send({ fullName: 'Pat Pending', offersOnsite: false, offersRemote: false, serviceRadiusKm: 20, skills: [] }).expect(400);
    const base = { offersOnsite: true, offersRemote: true, serviceRadiusKm: 30, skills: [{ skillId: skill('windows'), proficiency: 3 }] };
    // Address and sales-tax numbers are checked: postal code format, GST/HST and QST formats, QST only in Quebec.
    const bad = async (extra: object, msg: string) =>
      expect(JSON.stringify((await request(s).put('/technicians/me/profile').set(await auth('pending')).send({ firstName: 'Pat', lastName: 'Pending', ...base, ...extra }).expect(400)).body)).toContain(msg);
    await bad({ homeAddress: { countryCode: 'CA', regionCode: 'QC', city: 'Gatineau', street: '1 Rue Main', postalCode: '12345' } }, 'postal or ZIP');
    await bad({ tax: { registered: true } }, 'GST/HST number');
    await bad({ tax: { registered: true, gstHstNumber: '12345' } }, 'GST/HST number');
    await bad({ homeAddress: { countryCode: 'CA', regionCode: 'ON', city: 'Ottawa', street: '1 Main St', postalCode: 'K1A 0B1' },
                tax: { registered: true, gstHstNumber: '123456789RT0001', qstNumber: '1234567890TQ0001' } }, 'only for Quebec');
    await bad({ email: 'not-an-email' }, 'email');
    await bad({ firstName: undefined }, 'first and last name');
    await request(s).put('/technicians/me/profile').set(await auth('pending')).send({ ...base }).expect(400); // needs a name

    const saved = await request(s).put('/technicians/me/profile').set(await auth('pending')).send({
      firstName: 'Pat', lastName: 'Pending', email: 'pat@example.test', adultConfirmed: true,
      bio: '10 years fixing PCs', offersOnsite: true, offersRemote: true, serviceRadiusKm: 30,
      skills: [{ skillId: skill('windows'), proficiency: 3 }, { skillId: skill('printers'), proficiency: 2 }],
      homeAddress: { countryCode: 'CA', regionCode: 'qc', city: 'Gatineau', street: '25 Rue Laurier', postalCode: 'j8x 4c8' },
      tax: { registered: true, gstHstNumber: '123456789 RT0001', qstNumber: '1234567890-TQ0001', businessName: 'Pat Repairs' },
    }).expect(200);
    expect(saved.body).toMatchObject({
      full_name: 'Pat Pending', first_name: 'Pat', last_name: 'Pending', email: 'pat@example.test', offers_remote: true, service_radius_km: 30,
      status: 'pending_review', home_region_code: 'QC', home_postal_code: 'J8X 4C8', tax_registered: true,
      gst_hst_number: '123456789RT0001', qst_number: '1234567890TQ0001', business_name: 'Pat Repairs',
    });
    expect(saved.body.adult_confirmed_at).toBeTruthy();
    // Moving out of Quebec drops the QST number; not registered clears both numbers.
    const moved = await request(s).put('/technicians/me/profile').set(await auth('pending')).send({
      fullName: 'Pat Pending', ...base, skills: [{ skillId: skill('windows'), proficiency: 3 }, { skillId: skill('printers'), proficiency: 2 }],
      homeAddress: { countryCode: 'CA', regionCode: 'ON', city: 'Ottawa', street: '1 Main St', postalCode: 'K1A 0B1' },
    }).expect(200);
    expect(moved.body).toMatchObject({ qst_number: null, gst_hst_number: '123456789RT0001', home_region_code: 'ON' });
    const unreg = await request(s).put('/technicians/me/profile').set(await auth('pending')).send({
      fullName: 'Pat Pending', ...base, skills: [{ skillId: skill('windows'), proficiency: 3 }, { skillId: skill('printers'), proficiency: 2 }],
      tax: { registered: false },
    }).expect(200);
    expect(unreg.body).toMatchObject({ tax_registered: false, gst_hst_number: null, qst_number: null });
    expect(saved.body.skills.map((x: { slug: string; verified: boolean }) => [x.slug, x.verified])).toEqual([['windows', false], ['printers', false]]);
    // dropping a skill removes it
    const again = await request(s).put('/technicians/me/profile').set(await auth('pending')).send({
      fullName: 'Pat Pending', offersOnsite: true, offersRemote: true, serviceRadiusKm: 30, skills: [{ skillId: skill('windows'), proficiency: 3 }],
    }).expect(200);
    expect(again.body.skills).toHaveLength(1);
    // customers don't have a technician profile
    await request(s).put('/technicians/me/profile').set(await auth('customer')).send({}).expect(403);

    // documents must be in the technician's own storage folder
    await request(s).post('/technicians/me/documents').set(await auth('pending'))
      .send({ kind: 'government_id', storagePath: `${ids.tech}/id.jpg` }).expect(400);
    await request(s).post('/technicians/me/documents').set(await auth('pending'))
      .send({ kind: 'government_id', storagePath: `${ids.pending}/../${ids.tech}/id.jpg` }).expect(400);
    const doc = await request(s).post('/technicians/me/documents').set(await auth('pending'))
      .send({ kind: 'government_id', storagePath: `${ids.pending}/id-front.jpg`, fileName: 'id-front.jpg' }).expect(201);
    await request(s).post('/technicians/me/documents').set(await auth('pending'))
      .send({ kind: 'government_id', storagePath: `${ids.pending}/id-front.jpg` }).expect(409);
    // The selfie goes in the public avatars folder, own folder only; customers will see it.
    await request(s).post('/technicians/me/avatar').set(await auth('pending')).send({ storagePath: `${ids.tech}/selfie.jpg` }).expect(400);
    const withPhoto = await request(s).post('/technicians/me/avatar').set(await auth('pending')).send({ storagePath: `${ids.pending}/selfie-1.jpg` }).expect(201);
    expect(withPhoto.body.avatar_url).toMatch(new RegExp(`/storage/v1/object/public/avatars/${ids.pending}/selfie-1\\.jpg$`));
    // which ID it is, and which side
    const idBack = await request(s).post('/technicians/me/documents').set(await auth('pending'))
      .send({ kind: 'government_id', storagePath: `${ids.pending}/id-back.jpg`, idType: 'pr_card', side: 'back' }).expect(201);
    expect(idBack.body).toMatchObject({ id_type: 'pr_card', side: 'back' });
    await request(s).post('/technicians/me/documents').set(await auth('pending'))
      .send({ kind: 'government_id', storagePath: `${ids.pending}/id-x.jpg`, idType: 'library_card' }).expect(400);
    await request(s).delete(`/technicians/me/documents/${idBack.body.id}`).set(await auth('pending')).expect(200);
    // They can send the profile before every document is in (Georges' rule), but can't be approved without a police check.
    const submitted = await request(s).post('/technicians/me/submit').set(await auth('pending')).expect(201);
    expect(submitted.body.submitted_at).toBeTruthy();
    expect(submitted.body.missing_documents).toEqual(['a police background check']);
    expect((await request(s).post(`/technicians/${ids.pending}/approve`).set(await auth('admin')).expect(409)).body.message).toContain('police background check');
    await request(s).post('/technicians/me/documents').set(await auth('pending'))
      .send({ kind: 'police_check', storagePath: `${ids.pending}/police.pdf`, fileName: 'police.pdf' }).expect(201);

    // admin review queue: only admins
    await request(s).get('/technicians?status=pending_review').set(await auth('customer')).expect(403);
    const queue = await request(s).get('/technicians?status=pending_review').set(await auth('admin')).expect(200);
    expect(queue.body.map((t: { id: string }) => t.id)).toContain(ids.pending);
    expect(queue.body.find((t: { id: string }) => t.id === ids.pending).documents.map((d: { kind: string }) => d.kind).sort()).toEqual(['government_id', 'police_check']);

    // rejected with a reason the technician can read; they fix it and resubmit
    await request(s).post(`/technicians/${ids.pending}/reject`).set(await auth('admin')).send({ note: 'ID photo is blurry' }).expect(201);
    const mine = await request(s).get('/technicians/me/profile').set(await auth('pending')).expect(200);
    expect(mine.body).toMatchObject({ status: 'rejected', review_note: 'ID photo is blurry' });
    await request(s).post('/technicians/me/online').set(await auth('pending')).send({ online: true }).expect(409);
    await request(s).delete(`/technicians/me/documents/${doc.body.id}`).set(await auth('pending')).expect(200);
    // an admin can't approve while the ID is missing
    expect((await request(s).post(`/technicians/${ids.pending}/approve`).set(await auth('admin')).expect(409)).body.message).toContain('work in Canada or the USA');
    await request(s).post('/technicians/me/documents').set(await auth('pending'))
      .send({ kind: 'government_id', storagePath: `${ids.pending}/id-front-2.jpg` }).expect(201);
    expect((await request(s).post('/technicians/me/submit').set(await auth('pending')).expect(201)).body.status).toBe('pending_review');

    // approved: documents accepted, skills verified, and they can go online
    await request(s).post(`/technicians/${ids.pending}/approve`).set(await auth('admin')).expect(201);
    const approved = await request(s).get('/technicians/me/profile').set(await auth('pending')).expect(200);
    expect(approved.body).toMatchObject({ status: 'approved', review_note: null, missing_documents: [] });
    expect(approved.body.documents.every((d: { status: string }) => d.status === 'accepted')).toBe(true);
    expect(approved.body.skills.every((x: { verified: boolean }) => x.verified)).toBe(true);
    // accepted documents can't be deleted by the technician
    await request(s).delete(`/technicians/me/documents/${approved.body.documents[0].id}`).set(await auth('pending')).expect(404);
    await request(s).post('/technicians/me/online').set(await auth('pending')).send({ online: true }).expect(201);

    // suspending takes them offline at once
    await request(s).post(`/technicians/${ids.pending}/suspend`).set(await auth('admin')).send({ note: 'Customer complaint under review' }).expect(201);
    expect((await sql`select is_online, status from technicians where id = ${ids.pending}`)[0]).toEqual({ is_online: false, status: 'suspended' });
  });

  it('AI helper: suggests safe steps and a real local service; limits use; the summary goes to the technician', async () => {
    const s = app.getHttpServer();
    const fake = (globalThis as { fakeAi?: { calls: { description: string; services: { slug: string }[]; city: string | null }[] } }).fakeAi!;
    const ottawa = { lat: 45.4215, lng: -75.6972, countryCode: 'CA' };
    await request(s).post('/assist/triage').set(await auth('tech')).send({ description: 'My wifi keeps dropping', ...ottawa }).expect(403);
    await request(s).post('/assist/triage').set(await auth('customer')).send({ description: 'wifi', ...ottawa }).expect(400);

    const r = await request(s).post('/assist/triage').set(await auth('customer')).send({ description: 'My wifi keeps dropping in the bedroom', ...ottawa }).expect(201);
    // the AI only sees services offered here, with the city name
    expect(fake.calls.at(-1)!.city).toBe('Ottawa');
    expect(fake.calls.at(-1)!.services.map((x) => x.slug)).toContain('windows-install');
    // Wi-Fi setup is on-site only, so a "remote" suggestion is corrected; steps are capped at 4
    expect(r.body).toMatchObject({ service_slug: 'wifi-setup', delivery_mode: 'onsite', safety_warning: null, service: { slug: 'wifi-setup', priceCents: 9900, currency: 'cad' } });
    expect(r.body.self_help_steps).toHaveLength(4);

    // a made-up service is dropped; the safety warning is kept
    const smoke = await request(s).post('/assist/triage').set(await auth('customer')).send({ description: 'Laptop smells like smoke when charging', ...ottawa }).expect(201);
    expect(smoke.body).toMatchObject({ service_slug: null, service: null, delivery_mode: null, safety_warning: 'Unplug it and stop using it.' });

    // Booking with the suggestion: the technician sees the AI summary on the ring and on the job card.
    const job = await request(s).post('/jobs').set(await auth('customer'))
      .send({ serviceId: r.body.service.id, ...ottawa, description: 'My wifi keeps dropping in the bedroom', aiSummary: r.body.summary, aiSelfHelpShown: true }).expect(201);
    expect((await sql`select ai_summary, ai_self_help_shown from jobs where id = ${job.body.id}`)[0]).toEqual({ ai_summary: 'Wi-Fi keeps dropping in the bedroom.', ai_self_help_shown: true });
    await request(s).post(`/jobs/${job.body.id}/cancel`).set(await auth('customer')).send({}).expect(201);

    // usage is recorded (tokens only, never the text) and limited per person
    const rows = await sql`select model, input_tokens, ok from ai_requests where user_id = ${ids.customer}`;
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain('wifi');
    await sql`insert into ai_requests (user_id) select ${ids.customer}::uuid from generate_series(1, 8)`;
    expect((await request(s).post('/assist/triage').set(await auth('customer')).send({ description: 'My wifi keeps dropping again', ...ottawa }).expect(429)).body.code).toBe('AI_LIMIT');
  });

  it('chat between customer and technician on a job; admin jobs board, job details and customers', async () => {
    const s = app.getHttpServer();
    const [{ id: jobId }] = await sql<{ id: string }[]>`
      insert into jobs (customer_id, title, location, status, match_mode, assigned_technician_id, price_cents, currency)
      values (${ids.customer}, 'Chat test printer', 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'accepted', 'customer_pick', ${ids.tech}, 9900, 'cad')
      returning id`;
    const m1 = await request(s).post(`/jobs/${jobId}/messages`).set(await auth('customer')).send({ body: '  Side door, please  ' }).expect(201);
    expect(m1.body).toMatchObject({ body: 'Side door, please', mine: true, sender_role: 'customer' });
    await request(s).post(`/jobs/${jobId}/messages`).set(await auth('tech')).send({ body: 'On my way' }).expect(201);
    await request(s).post(`/jobs/${jobId}/messages`).set(await auth('tech')).send({ body: '   ' }).expect(400);
    await request(s).post(`/jobs/${jobId}/messages`).set(await auth('other')).send({ body: 'hi' }).expect(404);
    await request(s).get(`/jobs/${jobId}/messages`).set(await auth('other')).expect(404);
    await request(s).post(`/jobs/${jobId}/messages`).set(await auth('admin')).send({ body: 'hi' }).expect(403);

    const tech = await request(s).get(`/jobs/${jobId}/messages`).set(await auth('tech')).expect(200);
    expect(tech.body.canSend).toBe(true);
    expect(tech.body.messages.map((m: { body: string; mine: boolean }) => [m.body, m.mine])).toEqual([['Side door, please', false], ['On my way', true]]);
    const newer = await request(s).get(`/jobs/${jobId}/messages?after=${m1.body.id}`).set(await auth('customer')).expect(200);
    expect(newer.body.messages).toHaveLength(1);

    // Admin jobs board and details (support and disputes can read the chat).
    await request(s).get('/admin/jobs').set(await auth('customer')).expect(403);
    const board = await request(s).get('/admin/jobs?view=active&q=printer').set(await auth('admin')).expect(200);
    expect(board.body).toEqual([expect.objectContaining({ id: jobId, status: 'accepted', customer_name: 'Casey', technician_name: 'Alex Tech', message_count: 2 })]);
    const detail = await request(s).get(`/admin/jobs/${jobId}`).set(await auth('admin')).expect(200);
    expect(detail.body.messages.map((m: { sender_role: string }) => m.sender_role)).toEqual(['customer', 'technician']);
    expect(detail.body.history.length).toBeGreaterThan(0);
    expect(detail.body.customer.name).toBe('Casey');

    // Chat closes when the job ends; admin can cancel a job from the board.
    await request(s).post(`/jobs/${jobId}/cancel`).set(await auth('admin')).send({ reason: 'Duplicate request' }).expect(201);
    await request(s).post(`/jobs/${jobId}/messages`).set(await auth('customer')).send({ body: 'still there?' }).expect(409);
    expect((await request(s).get(`/jobs/${jobId}/messages`).set(await auth('customer')).expect(200)).body.canSend).toBe(false);
    expect((await request(s).get('/admin/jobs?view=active&q=printer').set(await auth('admin')).expect(200)).body).toEqual([]);

    // Dashboard numbers and invoices: admins only.
    await request(s).get(`/admin/overview?since=${new Date(0).toISOString()}`).set(await auth('customer')).expect(403);
    const overview = (await request(s).get(`/admin/overview?since=${new Date(0).toISOString()}`).set(await auth('admin')).expect(200)).body;
    expect(overview.technician_share_percent).toBe(70);
    expect(overview.jobs_today).toBeGreaterThan(0);
    expect(overview.accepted_week).toBeGreaterThanOrEqual(overview.first_ring_week);
    await request(s).get('/admin/overview?since=yesterday').set(await auth('admin')).expect(400);
    await request(s).get('/admin/invoices').set(await auth('customer')).expect(403);
    const invoices = (await request(s).get('/admin/invoices').set(await auth('admin')).expect(200)).body;
    expect(invoices.every((i: { number: string; total_cents: number }) => i.number && i.total_cents >= 0)).toBe(true);

    // Customers list and blocking.
    const customers = await request(s).get('/admin/customers?q=casey').set(await auth('admin')).expect(200);
    expect(customers.body[0]).toMatchObject({ id: ids.customer, full_name: 'Casey', is_blocked: false });
    expect(customers.body[0].jobs).toBeGreaterThan(0);
    await request(s).post(`/admin/customers/${ids.tech}/block`).set(await auth('admin')).send({ blocked: true }).expect(404); // only customers
    await request(s).post(`/admin/customers/${ids.other}/block`).set(await auth('admin')).send({ blocked: true, note: 'test' }).expect(201);
    await request(s).get('/jobs/00000000-0000-4000-8000-000000000000').set(await auth('other')).expect(403);
    await request(s).post(`/admin/customers/${ids.other}/block`).set(await auth('admin')).send({ blocked: false }).expect(201);
    expect((await sql`select count(*)::int as n from audit_log where entity = 'customer' and entity_id = ${ids.other}`)[0]!.n).toBe(2);
  });

  it('chat safety: abusive messages are refused, a report opens an urgent case, a block closes the chat and stops matching', async () => {
    const s = app.getHttpServer();
    const [{ id: jobId }] = await sql<{ id: string }[]>`
      insert into jobs (customer_id, title, location, status, match_mode, assigned_technician_id, price_cents, currency)
      values (${ids.other}, 'Chat safety', 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'accepted', 'customer_pick', ${ids.tech}, 9900, 'cad') returning id`;
    const say = async (who: keyof typeof ids, body: string) => request(s).post(`/jobs/${jobId}/messages`).set(await auth(who)).send({ body });
    expect((await say('tech', 'I will KILL you!')).status).toBe(400);
    expect((await say('tech', 'Va te faire foutre')).status).toBe(400);
    expect((await say('tech', 'The update will kill your old printer driver, that is fine')).status).toBe(201);

    const report = async (who: keyof typeof ids, body: object) => request(s).post(`/jobs/${jobId}/report-person`).set(await auth(who)).send(body);
    expect((await report('customer', { reason: 'abuse' })).status).toBe(404); // not their job
    expect((await report('other', { reason: 'nope' })).status).toBe(400);
    expect((await report('other', { reason: 'scam', details: 'Asked for cash' })).body).toEqual({ reported: true, blocked: false });
    expect((await say('other', 'ok')).status).toBe(201); // a report alone leaves the chat open
    expect((await report('other', { reason: 'abuse', block: true })).body).toEqual({ reported: true, blocked: true });
    for (const who of ['other', 'tech'] as const) {
      expect((await say(who, 'hello')).status).toBe(403);
      expect((await request(s).get(`/jobs/${jobId}/messages`).set(await auth(who)).expect(200)).body.canSend).toBe(false);
    }
    const cases = await request(s).get('/admin/cases?q=Chat report').set(await auth('admin')).expect(200);
    expect(cases.body).toEqual([expect.objectContaining({ subject: 'Chat report: technician', priority: 'urgent', job_id: jobId })]);
    const one = await request(s).get(`/admin/cases/${cases.body[0].id}`).set(await auth('admin')).expect(200);
    expect(one.body.events.map((e: { kind: string }) => e.kind)).toEqual(['opened', 'note']);
    expect(one.body.events[0].body).toContain('Asked for cash');

    // Never matched again, in either direction; other customers still see the technician.
    await sql`update jobs set status = 'cancelled' where id = ${jobId}`;
    await sql`update technicians set is_online = true, last_location_at = now(), last_location = 'SRID=4326;POINT(-73.5675 45.5020)'::geography where id = ${ids.tech}`;
    const seen = async (customer: string) => {
      const [j] = await sql<{ id: string }[]>`insert into jobs (customer_id, title, location, status, match_mode)
        values (${customer}, 'Match', 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'draft', 'customer_pick') returning id`;
      const rows = await sql<{ id: string }[]>`select technician_id as id from find_candidate_technicians(${j!.id}::uuid)`;
      return rows.map((r) => r.id);
    };
    expect(await seen(ids.customer)).toContain(ids.tech);
    expect(await seen(ids.other)).not.toContain(ids.tech);
    await sql`delete from user_blocks`;
    expect(await seen(ids.other)).toContain(ids.tech);

    // Demo (store reviewer) accounts only meet each other.
    await sql`update profiles set is_demo = true where id = ${ids.tech}`;
    expect(await seen(ids.customer)).not.toContain(ids.tech);
    await sql`update profiles set is_demo = true where id = ${ids.other}`;
    expect(await seen(ids.other)).toEqual([ids.tech]);
    await sql`update profiles set is_demo = false`;
    await sql`delete from jobs where title = 'Match'`;
    await sql`delete from support_cases where job_id = ${jobId}`;
  });

  it('public pages: privacy, terms and support in both languages, never with TODO placeholders', async () => {
    const s = app.getHttpServer();
    const docs = await request(s).get('/legal/current?audience=customer&language=fr').expect(200);
    expect(docs.body.map((d: { url: string }) => d.url).sort()).toEqual(['https://eze-api.onrender.com/pages/privacy?lang=fr', 'https://eze-api.onrender.com/pages/terms-customers?lang=fr']);
    for (const page of ['privacy', 'terms-customers', 'terms-technicians', 'support']) {
      for (const lang of ['en', 'fr']) {
        const r = await request(s).get(`/pages/${page}?lang=${lang}`).expect(200).expect('Content-Type', /text\/html/);
        expect(r.text).toContain(`<html lang="${lang}">`);
        expect(r.text).not.toMatch(/TODO|TBD|\{\w+\}|\*\*/);
      }
    }
    await sql`update platform_settings set value = '"Test <Co> Inc."'::jsonb where key = 'company_legal_name'`;
    expect((await request(s).get('/pages/privacy').expect(200)).text).toContain('Test &lt;Co&gt; Inc.');
    await request(s).get('/pages/toString').expect(404);
    expect((await request(s).get('/assist/info').expect(200)).body).toEqual({ enabled: true, provider: null });
  });

  it('report a problem after a job; admin decides and records a refund', async () => {
    const s = app.getHttpServer();
    const [{ id: jobId }] = await sql<{ id: string }[]>`
      insert into jobs (customer_id, title, location, status, match_mode, assigned_technician_id, price_cents, currency)
      values (${ids.customer}, 'Dispute test laptop', 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'in_progress', 'customer_pick', ${ids.tech}, 9900, 'cad')
      returning id`;
    const report = { reason: 'not_fixed', details: 'The laptop still does not start after the visit.' };
    // only once the job has ended, only the people on the job, with enough detail
    await request(s).post(`/jobs/${jobId}/disputes`).set(await auth('customer')).send(report).expect(409);
    await sql`update jobs set status = 'pending_completion' where id = ${jobId}`;
    await sql`update jobs set status = 'completed' where id = ${jobId}`;
    await request(s).post(`/jobs/${jobId}/disputes`).set(await auth('other')).send(report).expect(404);
    await request(s).post(`/jobs/${jobId}/disputes`).set(await auth('customer')).send({ reason: 'not_fixed', details: 'bad' }).expect(400);
    const opened = await request(s).post(`/jobs/${jobId}/disputes`).set(await auth('customer')).send(report).expect(201);
    expect(opened.body).toMatchObject({ status: 'open', opener_role: 'customer' });
    await request(s).post(`/jobs/${jobId}/disputes`).set(await auth('tech')).send({ reason: 'other', details: 'Customer was not home at first.' }).expect(409);
    expect((await request(s).get(`/jobs/${jobId}/disputes`).set(await auth('tech')).expect(200)).body).toHaveLength(1);

    await request(s).get('/admin/disputes').set(await auth('customer')).expect(403);
    const open = await request(s).get('/admin/disputes').set(await auth('admin')).expect(200);
    expect(open.body).toEqual([expect.objectContaining({ id: opened.body.id, job_title: 'Dispute test laptop', opened_by_name: 'Casey', price_cents: 9900 })]);
    await request(s).post(`/admin/disputes/${opened.body.id}/resolve`).set(await auth('admin')).send({ outcome: 'refund_partial', note: 'Half back' }).expect(400);
    await request(s).post(`/admin/disputes/${opened.body.id}/resolve`).set(await auth('admin')).send({ outcome: 'refund_partial', refundCents: 20000, note: 'Too much' }).expect(409);
    const done = await request(s).post(`/admin/disputes/${opened.body.id}/resolve`).set(await auth('admin'))
      .send({ outcome: 'refund_partial', refundCents: 4950, note: 'Half refunded; technician will return for free.' }).expect(201);
    expect(done.body).toMatchObject({ status: 'resolved', refund_cents: 4950, refund_status: 'pending' });
    await request(s).post(`/admin/disputes/${opened.body.id}/resolve`).set(await auth('admin')).send({ outcome: 'no_refund', note: 'again' }).expect(409);
    const seen = await request(s).get(`/jobs/${jobId}/disputes`).set(await auth('customer')).expect(200);
    expect(seen.body[0]).toMatchObject({ outcome: 'refund_partial', resolution_note: 'Half refunded; technician will return for free.' });
    // a new report can be opened after the first is resolved
    await request(s).post(`/jobs/${jobId}/disputes`).set(await auth('tech')).send({ reason: 'other', details: 'Customer was not home at first.' }).expect(201);
    expect((await request(s).get('/admin/disputes?status=resolved').set(await auth('admin')).expect(200)).body).toHaveLength(1);

    // an admin can open one for someone who phoned, once the job has ended and nothing else is open
    const phoned = { onBehalfOf: 'customer', reason: 'damage', details: 'Phoned: the screen hinge is cracked.' };
    await request(s).post(`/admin/jobs/${jobId}/disputes`).set(await auth('customer')).send(phoned).expect(403);
    await request(s).post(`/admin/jobs/${jobId}/disputes`).set(await auth('admin')).send(phoned).expect(409);
    const [mine] = (await request(s).get('/admin/disputes').set(await auth('admin')).expect(200)).body;
    await request(s).post(`/admin/disputes/${mine.id}/resolve`).set(await auth('admin')).send({ outcome: 'no_refund', note: 'Nothing to do' }).expect(201);
    await request(s).post(`/admin/jobs/${jobId}/disputes`).set(await auth('admin')).send(phoned).expect(201);
    expect((await request(s).get('/admin/disputes').set(await auth('admin')).expect(200)).body).toEqual([
      expect.objectContaining({ opener_role: 'customer', opened_by_name: 'Casey', opened_for_them: true, opened_by_admin_name: 'Admin', reason: 'damage' })]);
    expect((await request(s).get(`/jobs/${jobId}/disputes`).set(await auth('customer')).expect(200)).body).toHaveLength(3);
  });

  it('support cases: open, note, close and reopen; linked to the account by email or phone; admins only', async () => {
    const s = app.getHttpServer();
    const caller = '00000000-0000-4000-8000-0000000000c5';
    await sql`insert into auth.users (id, email, phone, raw_user_meta_data) values (${caller}, 'cam@case.test', '+16135550142', '{"full_name":"Cam Caller"}')`;
    const input = { subject: 'Cannot sign in', details: 'The code never arrives.', category: 'account', priority: 'urgent', contact: '(613) 555-0142' };
    await request(s).get('/admin/cases').set(await auth('customer')).expect(403);
    await request(s).post('/admin/cases').set(await auth('customer')).send(input).expect(403);
    await request(s).post('/admin/cases').set(await auth('admin')).send({ ...input, subject: '' }).expect(400);
    const plain = await request(s).post('/admin/cases').set(await auth('admin')).send({ subject: 'Do you serve Kingston?', details: 'Asked by email.', contact: 'nobody@else.test' }).expect(201);
    expect(plain.body).toMatchObject({ requester_id: null, contact: 'nobody@else.test', category: 'other', priority: 'normal' });
    const c = await request(s).post('/admin/cases').set(await auth('admin')).send(input).expect(201);
    // found by phone, so the contact is not copied onto the case
    expect(c.body).toMatchObject({ requester_id: caller, requester_name: 'Cam Caller', contact: null, status: 'open', number: plain.body.number + 1 });
    expect((await request(s).post('/admin/cases').set(await auth('admin')).send({ ...input, contact: 'CAM@case.test' }).expect(201)).body.requester_id).toBe(caller);
    // urgent first
    const open = (await request(s).get('/admin/cases').set(await auth('admin')).expect(200)).body;
    expect(open.map((x: { priority: string }) => x.priority)).toEqual(['urgent', 'urgent', 'normal']);
    expect((await request(s).get('/admin/cases?q=kingston').set(await auth('admin')).expect(200)).body).toHaveLength(1);
    expect((await request(s).get('/admin/cases/count').set(await auth('admin')).expect(200)).body).toEqual({ open: 3 });

    const at = `/admin/cases/${c.body.id}`;
    await request(s).post(`${at}/notes`).set(await auth('admin')).send({ note: 'Asked them to try again.' }).expect(201);
    await request(s).post(`${at}/close`).set(await auth('admin')).send({}).expect(400); // closing needs a reason
    const closed = await request(s).post(`${at}/close`).set(await auth('admin')).send({ note: 'Works now.' }).expect(201);
    expect(closed.body).toMatchObject({ status: 'closed', closed_at: expect.any(String) });
    await request(s).post(`${at}/close`).set(await auth('admin')).send({ note: 'Again' }).expect(409);
    expect((await request(s).get('/admin/cases?status=closed').set(await auth('admin')).expect(200)).body).toHaveLength(1);
    const again = await request(s).post(`${at}/reopen`).set(await auth('admin')).send({ note: 'Broken again.' }).expect(201);
    expect(again.body).toMatchObject({ status: 'open', closed_at: null });
    expect(again.body.events.map((e: { kind: string }) => e.kind)).toEqual(['opened', 'note', 'closed', 'reopened']);
    await request(s).post('/admin/cases/00000000-0000-4000-8000-000000000000/close').set(await auth('admin')).send({ note: 'None' }).expect(404);
  });

  it('my account: name, saved addresses, and deleting the account erases personal details but keeps job records', async () => {
    const s = app.getHttpServer();
    const leaver = '00000000-0000-4000-8000-0000000000d1';
    await sql`insert into auth.users (id, email, phone, raw_user_meta_data) values (${leaver}, 'leaver@test', '+15550001111', '{"full_name":"Lee Leaver"}')`;
    const as = async () => ({ Authorization: `Bearer ${await token(leaver)}` });

    expect((await request(s).get('/me').set(await as()).expect(200)).body).toMatchObject({ full_name: 'Lee Leaver', role: 'customer' });
    await request(s).put('/me').set(await as()).send({ fullName: 'L' }).expect(400);
    expect((await request(s).put('/me').set(await as()).send({ fullName: 'Lee L.', locale: 'fr' }).expect(200)).body).toMatchObject({ full_name: 'Lee L.', locale: 'fr' });

    const home = await request(s).post('/me/addresses').set(await as()).send({ label: 'Home', addressText: '12 Rue Principale, Gatineau, apt 3', lat: 45.48, lng: -75.7 }).expect(201);
    expect(home.body).toMatchObject({ label: 'Home', lat: 45.48, lng: -75.7 });
    expect((await request(s).get('/me/addresses').set(await as()).expect(200)).body).toHaveLength(1);
    await request(s).delete(`/me/addresses/${home.body.id}`).set(await auth('customer')).expect(404); // not theirs
    await request(s).post('/me/addresses').set(await as()).send({ label: 'Office', addressText: '1 Office Rd, Ottawa', lat: 45.42, lng: -75.69 }).expect(201);

    // can't delete while a job is underway
    const [{ id: jobId }] = await sql<{ id: string }[]>`
      insert into jobs (customer_id, title, location, status, match_mode, assigned_technician_id, price_cents, currency)
      values (${leaver}, 'Leaver job', 'SRID=4326;POINT(-75.7 45.48)'::geography, 'accepted', 'customer_pick', ${ids.tech}, 9900, 'cad') returning id`;
    await request(s).delete('/me').set(await as()).expect(409);
    await sql`update jobs set status = 'cancelled' where id = ${jobId}`;

    expect((await request(s).delete('/me').set(await as()).expect(200)).body).toEqual({ deleted: true });
    const [p] = await sql`select full_name, email, phone, is_blocked, deleted_at from profiles where id = ${leaver}`;
    expect(p).toMatchObject({ full_name: null, email: null, phone: null, is_blocked: true });
    expect(p!.deleted_at).not.toBeNull();
    expect((await sql`select count(*)::int as n from customer_addresses where customer_id = ${leaver}`)[0]!.n).toBe(0);
    expect((await sql`select count(*)::int as n from jobs where id = ${jobId}`)[0]!.n).toBe(1); // records kept
    await request(s).get('/me').set(await as()).expect(403); // signed out for good
  });

  it('French: catalog and skills come back in French; the account language can be saved on its own', async () => {
    const s = app.getHttpServer();
    const fr = await request(s).get('/catalog?lat=45.5019&lng=-73.5674&lang=fr').expect(200);
    const names = fr.body.categories.flatMap((c: { name: string; services: { name: string }[] }) => [c.name, ...c.services.map((x) => x.name)]);
    expect(names).toContain('Réseau et Wi-Fi');
    expect(names).toContain('Installation Wi-Fi ou correction de zones mortes');
    const en = await request(s).get('/catalog?lat=45.5019&lng=-73.5674').expect(200);
    expect(en.body.categories.map((c: { name: string }) => c.name)).toContain('Networking & Wi-Fi');
    const skills = await request(s).get('/skills?lang=fr').expect(200);
    expect(skills.body.flatMap((c: { skills: { name: string }[] }) => c.skills.map((k) => k.name))).toContain('Imprimantes et numériseurs');
    expect((await request(s).put('/me').set(await auth('customer')).send({ locale: 'fr' }).expect(200)).body).toMatchObject({ locale: 'fr', full_name: 'Casey' });
    await request(s).put('/me').set(await auth('customer')).send({}).expect(400);
    await request(s).put('/me').set(await auth('customer')).send({ locale: 'en' }).expect(200);
  });
  it('repeat accounts: a blocked person signing up again with a new number is flagged for an admin, not blocked', async () => {
    const s = app.getHttpServer();
    const banned = '00000000-0000-4000-8000-0000000000e1';
    const comeback = '00000000-0000-4000-8000-0000000000e2';
    const stranger = '00000000-0000-4000-8000-0000000000e3';
    await sql`insert into auth.users (id, phone, raw_user_meta_data) values
      (${banned}, '+15550002001', '{}'), (${comeback}, '+15550002002', '{}'), (${stranger}, '+15550002003', '{}')`;
    const as = async (id: string) => ({ Authorization: `Bearer ${await token(id)}` });
    const signup = (email: string, street: string, postalCode: string, firstName = 'Rob', lastName = 'Banks') => ({
      accountType: 'personal', firstName, lastName, email,
      address: { countryCode: 'CA', regionCode: 'ON', city: 'Ottawa', street, postalCode, lat: 45.42, lng: -75.69 },
    });

    await request(s).post('/me/signup').set(await as(banned)).send(signup('Rob.Banks+eze@Gmail.com', '12 Elm Street', 'K1A 0B1')).expect(201);
    await request(s).post('/me/device').set(await as(banned)).send({ deviceId: 'android-abc-123', platform: 'android' }).expect(201);
    await request(s).post('/me/device').set(await as(banned)).send({ deviceId: 'x', platform: 'android' }).expect(400);
    // no hashes leave the server, and the values themselves are never stored
    const stored = await sql<{ kind: string; value_hash: string }[]>`select kind, value_hash from account_signals where user_id = ${banned} order by kind`;
    expect(stored.map((r) => r.kind)).toEqual(['address', 'device', 'email', 'name_postal']);
    expect(stored.every((r) => /^[0-9a-f]{64}$/.test(r.value_hash))).toBe(true);

    // the admin blocks them
    await request(s).post(`/admin/customers/${banned}/block`).set(await auth('admin')).send({ blocked: true, note: 'Fraud' }).expect(201);

    // same person, new phone number: same phone (device) and the same Gmail written differently
    await request(s).post('/me/device').set(await as(comeback)).send({ deviceId: 'android-abc-123', platform: 'android' }).expect(201);
    await request(s).post('/me/signup').set(await as(comeback)).send(signup('robbanks@gmail.com', '99 Other Rd', 'K2P 1L4', 'Bobby', 'B')).expect(201);
    // someone unrelated is not flagged
    await request(s).post('/me/signup').set(await as(stranger)).send(signup('someone@else.com', '5 Pine Ave', 'J8X 4C8', 'Sam', 'Lee')).expect(201);

    await request(s).get('/admin/repeat-accounts').set(await as(comeback)).expect(403);
    const list = await request(s).get('/admin/repeat-accounts').set(await auth('admin')).expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({
      kinds: ['device', 'email'], status: 'open',
      account: { id: comeback, role: 'customer', is_blocked: false },
      matched_account: { id: banned, block_note: 'Fraud' },
    });
    expect((await request(s).get('/admin/repeat-accounts/count').set(await auth('admin')).expect(200)).body).toEqual({ open: 1 });
    // flagged only: the new account still works until an admin decides
    await request(s).get('/me').set(await as(comeback)).expect(200);

    // "not the same person" closes it; it only comes back if something new is shared
    const id = list.body[0].id;
    await request(s).post(`/admin/repeat-accounts/${id}`).set(await auth('admin')).send({ decision: 'not_same' }).expect(201);
    await request(s).post('/me/device').set(await as(comeback)).send({ deviceId: 'android-abc-123', platform: 'android' }).expect(201);
    expect((await sql`select status from account_matches where id = ${id}`)[0]!.status).toBe('not_same');
    await request(s).post('/me/signup').set(await as(comeback)).send(signup('robbanks@gmail.com', '12 Elm St.', 'k1a0b1', 'Bobby', 'B')).expect(201);
    const reopened = (await sql<{ status: string; kinds: string[] }[]>`select status, kinds from account_matches where id = ${id}`)[0]!;
    expect(reopened).toEqual({ status: 'open', kinds: ['address', 'device', 'email'] });

    // "same person" blocks the new account
    await request(s).post(`/admin/repeat-accounts/${id}`).set(await auth('admin')).send({ decision: 'same_person', note: 'Same phone and address' }).expect(201);
    await request(s).get('/me').set(await as(comeback)).expect(403);
    expect((await request(s).get('/admin/repeat-accounts').set(await auth('admin')).expect(200)).body).toEqual([]);

    // a technician who matches a suspended technician can't be approved until an admin decides
    const oldTech = '00000000-0000-4000-8000-0000000000e4';
    const newTech = '00000000-0000-4000-8000-0000000000e5';
    await sql`insert into auth.users (id, phone, raw_user_meta_data) values
      (${oldTech}, '+15550002004', '{"role":"technician"}'), (${newTech}, '+15550002005', '{"role":"technician"}')`;
    const techProfile = { firstName: 'Tess', lastName: 'Tech', offersOnsite: true, offersRemote: false, serviceRadiusKm: 20, skills: [],
                          tax: { registered: true, gstHstNumber: '987654321RT0001' } };
    await request(s).put('/technicians/me/profile').set(await as(oldTech)).send(techProfile).expect(200);
    await request(s).post(`/technicians/${oldTech}/suspend`).set(await auth('admin')).send({ note: 'No-shows' }).expect(201);
    await request(s).put('/technicians/me/profile').set(await as(newTech)).send({ ...techProfile, firstName: 'T.' }).expect(200);
    const techMatch = (await request(s).get('/admin/repeat-accounts').set(await auth('admin')).expect(200)).body;
    expect(techMatch).toHaveLength(1);
    expect(techMatch[0]).toMatchObject({ kinds: ['gst_hst'], account: { id: newTech, role: 'technician' }, matched_account: { id: oldTech, technician_status: 'suspended' } });
    await sql`update profiles set avatar_url = 'https://x/selfie.jpg' where id = ${newTech}`;
    await sql`update technicians set adult_confirmed_at = now() where id = ${newTech}`;
    await sql`insert into technician_documents (technician_id, kind, storage_path) values
      (${newTech}, 'government_id', ${newTech + '/id.jpg'}), (${newTech}, 'police_check', ${newTech + '/police.pdf'})`;
    const blocked = await request(s).post(`/technicians/${newTech}/approve`).set(await auth('admin')).expect(409);
    expect(blocked.body.message).toContain('Repeat accounts');
    // reinstating the old technician clears the flag
    await sql`insert into technician_documents (technician_id, kind, storage_path) values
      (${oldTech}, 'government_id', ${oldTech + '/id.jpg'}), (${oldTech}, 'police_check', ${oldTech + '/police.pdf'})`;
    await sql`update profiles set avatar_url = 'https://x/old.jpg' where id = ${oldTech}`;
    await request(s).post(`/technicians/${oldTech}/approve`).set(await auth('admin')).expect(201);
    expect((await sql`select banned_at from profiles where id = ${oldTech}`)[0]!.banned_at).toBeNull();
    await request(s).post(`/technicians/${newTech}/approve`).set(await auth('admin')).expect(201);
  });
});
