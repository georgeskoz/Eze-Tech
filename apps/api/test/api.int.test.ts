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
              select ${ids.tech}::uuid, id, 3 from skills where slug = 'wifi-setup'`;

    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await sql?.end();
  });

  it('health is public, everything else needs a valid token', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
    await request(app.getHttpServer()).post('/jobs').send({}).expect(401);
    await request(app.getHttpServer()).post('/jobs').set({ Authorization: 'Bearer nonsense' }).send({}).expect(401);
  });

  it('a pending technician cannot go online; admin approves them', async () => {
    await request(app.getHttpServer()).post('/technicians/me/online').set(await auth('pending')).send({ online: true }).expect(409);
    await request(app.getHttpServer()).post(`/technicians/${ids.pending}/approve`).set(await auth('customer')).expect(403);
    await request(app.getHttpServer()).post(`/technicians/${ids.tech}/approve`).set(await auth('admin')).expect(201);
  });

  it('customer-pick flow: create, submit, see candidates, pick, tech accepts, job completes', async () => {
    const s = app.getHttpServer();
    await request(s).post('/technicians/me/online').set(await auth('tech')).send({ online: true }).expect(201);
    await request(s).post('/technicians/me/location').set(await auth('tech')).send({ lat: 45.503, lng: -73.567 }).expect(201);

    const [skill] = await sql<{ id: string }[]>`select id from skills where slug = 'wifi-setup'`;
    // technicians can't create jobs
    await request(s).post('/jobs').set(await auth('tech')).send({ title: 'x', lat: 0, lng: 0 }).expect(403);
    await request(s).post('/jobs').set(await auth('customer')).send({ title: 'no' }).expect(400);

    const created = await request(s).post('/jobs').set(await auth('customer'))
      .send({ title: 'Wi-Fi drops every hour', requiredSkillIds: [skill!.id], lat: 45.5019, lng: -73.5674, matchMode: 'customer_pick' })
      .expect(201);
    const jobId: string = created.body.id;
    expect(created.body.status).toBe('draft');

    // another customer can't see it
    await request(s).get(`/jobs/${jobId}`).set(await auth('other')).expect(404);

    const submitted = await request(s).post(`/jobs/${jobId}/submit`).set(await auth('customer')).expect(201);
    expect(submitted.body).toMatchObject({ dispatch: 'customer_picks', job: { status: 'searching' } });

    const cands = await request(s).get(`/jobs/${jobId}/candidates`).set(await auth('customer')).expect(200);
    expect(cands.body).toHaveLength(1);
    expect(cands.body[0]).toMatchObject({ technicianId: ids.tech, name: 'Alex Tech' });
    expect(cands.body[0].etaMinutes).toBeGreaterThan(0);

    const picked = await request(s).post(`/jobs/${jobId}/pick`).set(await auth('customer')).send({ technicianId: ids.tech }).expect(201);
    const current = await request(s).get('/technicians/me/offers/current').set(await auth('tech')).expect(200);
    expect(current.body.id).toBe(picked.body.offerId);

    // the customer can't accept on the tech's behalf
    await request(s).post(`/offers/${picked.body.offerId}/accept`).set(await auth('customer')).expect(403);
    await request(s).post(`/offers/${picked.body.offerId}/accept`).set(await auth('tech')).expect(201);
    await request(s).post(`/offers/${picked.body.offerId}/accept`).set(await auth('tech')).expect(409);

    for (const status of ['en_route', 'arrived', 'in_progress', 'pending_completion']) {
      const r = await request(s).post(`/jobs/${jobId}/status`).set(await auth('tech')).send({ status }).expect(201);
      expect(r.body.status).toBe(status);
    }
    // the tech can't mark it completed; only the customer confirms
    await request(s).post(`/jobs/${jobId}/status`).set(await auth('tech')).send({ status: 'completed' }).expect(403);
    const done = await request(s).post(`/jobs/${jobId}/status`).set(await auth('customer')).send({ status: 'completed' }).expect(201);
    expect(done.body.status).toBe('completed');
  });

  it('auto-match rings the best tech immediately', async () => {
    const s = app.getHttpServer();
    const created = await request(s).post('/jobs').set(await auth('other'))
      .send({ title: 'Router setup', lat: 45.5019, lng: -73.5674, matchMode: 'auto' }).expect(201);
    const r = await request(s).post(`/jobs/${created.body.id}/submit`).set(await auth('other')).expect(201);
    expect(r.body).toMatchObject({ dispatch: 'rang', job: { status: 'offered' } });
    const cancelled = await request(s).post(`/jobs/${created.body.id}/cancel`).set(await auth('other')).send({ reason: 'fixed it' }).expect(201);
    expect(cancelled.body.status).toBe('cancelled');
    const current = await request(s).get('/technicians/me/offers/current').set(await auth('tech')).expect(200);
    expect(current.body).toEqual({});
  });
});
