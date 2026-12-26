/**
 * Worker + push integration test against a real Postgres with migrations applied (TEST_DATABASE_URL).
 * Uses a fake Expo sender, so nothing leaves the machine.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSql, type Sql } from '@eze/db';
import { playDemo } from './demo.js';
import { PushNotifier } from './notifier.js';
import type { PushMessage, PushTicket } from './push.js';
import { DispatchWorker } from './worker.js';

const url = process.env.TEST_DATABASE_URL;
const cfg = { offerTtlSeconds: 30, searchRadiusKm: 25, maxCandidates: 10, maxOfferAttempts: 3, searchTimeoutMinutes: 15 };
const cust = '00000000-0000-4000-8000-00000000e0c1';
const tech = '00000000-0000-4000-8000-00000000e0a1';
const job = '00000000-0000-4000-8000-00000000e0b1';

const waitFor = async <T>(fn: () => T | undefined, ms = 3000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 25));
  }
};

describe.skipIf(!url)('dispatch worker pushes', () => {
  let sql: Sql;
  let worker: DispatchWorker;
  const sent: PushMessage[] = [];
  let reply: (m: PushMessage) => PushTicket = () => ({ status: 'ok' });

  beforeAll(async () => {
    sql = createSql(url, { max: 4, onnotice: () => {} });
    await sql`insert into auth.users (id, raw_user_meta_data) values
      (${cust}, '{"full_name":"Casey Customer"}'), (${tech}, '{"role":"technician","full_name":"Alex Tech"}')`;
    await sql`update technicians set status = 'approved', is_online = true, last_location_at = now(),
      last_location = 'SRID=4326;POINT(-73.5675 45.5020)'::geography where id = ${tech}`;
    await sql`insert into device_tokens (user_id, platform, token, app) values
      (${cust}, 'ios', 'ExponentPushToken[customer-1]', 'customer'),
      (${tech}, 'android', 'ExponentPushToken[tech-1]', 'technician'),
      (${tech}, 'android', 'ExponentPushToken[tech-old]', 'technician')`;
    const sender = async (msgs: PushMessage[]) => {
      sent.push(...msgs);
      return msgs.map(reply);
    };
    worker = new DispatchWorker(sql, cfg, new PushNotifier(sql, sender), { tickMs: 60_000, sweepEveryTicks: 100 });
    await worker.start();
  });
  afterAll(async () => {
    await worker?.stop();
  });

  it('rings the technician with a 30-second high-priority push, and drops dead phone tokens', async () => {
    reply = (m) => (m.to === 'ExponentPushToken[tech-old]' ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' });
    await sql`insert into jobs (id, customer_id, title, location, status, match_mode, price_cents, currency)
      values (${job}, ${cust}, 'Laptop will not boot', 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'draft', 'auto', 9900, 'cad')`;
    await sql`update jobs set status = 'searching' where id = ${job}`; // wakes the worker, which rings Alex
    const ring = await waitFor(() => sent.find((m) => m.to === 'ExponentPushToken[tech-1]' && m.data?.type === 'offer'));
    expect(ring).toMatchObject({ channelId: 'ring', priority: 'high', interruptionLevel: 'time-sensitive', title: 'New job: Laptop will not boot' });
    expect(ring.body).toContain('You earn $69.30');
    expect(ring.ttl).toBeGreaterThan(0);
    expect(ring.ttl).toBeLessThanOrEqual(30);
    expect(sent.some((m) => m.to.startsWith('ExponentPushToken[customer'))).toBe(false); // the customer isn't pinged for a ring
    await new Promise((r) => setTimeout(r, 200));
    expect(await sql`select token from device_tokens where user_id = ${tech}`).toEqual([{ token: 'ExponentPushToken[tech-1]' }]);
    reply = () => ({ status: 'ok' });
  });

  it('tells the customer as the job moves along, using the technician first name only', async () => {
    const [offer] = await sql<{ id: string }[]>`select id from job_offers where job_id = ${job} and status = 'ringing'`;
    await sql`select public.accept_job_offer(${offer!.id}::uuid, ${tech}::uuid)`;
    const accepted = await waitFor(() => sent.find((m) => m.data?.status === 'accepted'));
    expect(accepted).toMatchObject({ to: 'ExponentPushToken[customer-1]', title: 'Alex accepted your request' });
    expect(JSON.stringify(sent)).not.toContain('Alex Tech');

    for (const st of ['en_route', 'arrived', 'in_progress', 'pending_completion']) await sql`update jobs set status = ${st}::job_status where id = ${job}`;
    const confirm = await waitFor(() => sent.find((m) => m.data?.status === 'pending_completion'));
    expect(confirm.to).toBe('ExponentPushToken[customer-1]');
    await sql`update jobs set status = 'completed' where id = ${job}`;
    const done = await waitFor(() => sent.find((m) => m.data?.status === 'completed' && m.to === 'ExponentPushToken[tech-1]'));
    expect(done.body).toContain('you earned $69.30');
  });

  it('when the customer cancels, the technician is told (not the customer)', async () => {
    const job2 = '00000000-0000-4000-8000-00000000e0b2';
    await sql`insert into jobs (id, customer_id, title, location, status, match_mode, assigned_technician_id)
      values (${job2}, ${cust}, 'Printer offline', 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'accepted', 'customer_pick', ${tech})`;
    const before = sent.length;
    await sql`update jobs set status = 'cancelled', cancelled_by = ${cust} where id = ${job2}`;
    const msg = await waitFor(() => sent.slice(before).find((m) => m.data?.jobId === job2));
    expect(msg).toMatchObject({ to: 'ExponentPushToken[tech-1]', title: 'Job cancelled' });
    await new Promise((r) => setTimeout(r, 150));
    expect(sent.slice(before).filter((m) => m.data?.jobId === job2)).toHaveLength(1);
  });

  it('chat: a customer message is pushed to the technician only, with a short preview', async () => {
    const job3 = '00000000-0000-4000-8000-00000000e0b3';
    await sql`insert into jobs (id, customer_id, title, location, status, match_mode, assigned_technician_id)
      values (${job3}, ${cust}, 'Wi-Fi drops', 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'accepted', 'customer_pick', ${tech})`;
    const before = sent.length;
    await sql`insert into job_messages (job_id, sender_id, body) values (${job3}, ${cust}, ${'Side door please, ' + 'x'.repeat(200)})`;
    const msg = await waitFor(() => sent.slice(before).find((m) => m.data?.type === 'chat'));
    expect(msg).toMatchObject({ to: 'ExponentPushToken[tech-1]', title: 'Casey · Wi-Fi drops', data: { jobId: job3 } });
    expect(msg.body.length).toBeLessThanOrEqual(140);
    expect(msg.body.startsWith('Side door please')).toBe(true);
    await new Promise((r) => setTimeout(r, 150));
    expect(sent.slice(before).filter((m) => m.data?.type === 'chat')).toHaveLength(1);
  });

  it('speaks French to people whose account is in French, with the French service name', async () => {
    const job4 = '00000000-0000-4000-8000-00000000e0b4';
    await sql`update profiles set locale = 'fr' where id = ${cust}`;
    const [svc] = await sql<{ id: string; name: string }[]>`select id, name from services where slug = 'printer-setup'`;
    await sql`insert into jobs (id, customer_id, title, service_id, location, status, match_mode, assigned_technician_id)
      values (${job4}, ${cust}, ${svc!.name}, ${svc!.id}, 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'accepted', 'customer_pick', ${tech})`;
    const before = sent.length;
    await sql`update jobs set status = 'en_route' where id = ${job4}`;
    await sql`update jobs set status = 'arrived' where id = ${job4}`;
    const enRoute = await waitFor(() => sent.slice(before).find((m) => m.data?.jobId === job4 && m.data?.status === 'en_route'));
    expect(enRoute.title).toBe('Alex est en route');
    const arrived = await waitFor(() => sent.slice(before).find((m) => m.data?.jobId === job4 && m.data?.status === 'arrived'));
    expect(arrived).toMatchObject({ title: 'Alex est arrivé', body: "Installation d'imprimante" });
    await sql`update profiles set locale = 'en' where id = ${cust}`;
  });

  it('store reviewer demo: the demo technician answers and finishes the job; real people are never touched', async () => {
    const [dc, dt] = ['00000000-0000-4000-8000-00000000e0d1', '00000000-0000-4000-8000-00000000e0d2'];
    const [djob, rjob] = ['00000000-0000-4000-8000-00000000e0b8', '00000000-0000-4000-8000-00000000e0b9'];
    const now = { answer: 0, accepted: 0, en_route: 0, arrived: 0, in_progress: 0 };
    await sql`insert into auth.users (id, raw_user_meta_data) values (${dc}, '{"full_name":"Demo Customer"}'), (${dt}, '{"role":"technician","full_name":"Demo Tech"}')`;
    await sql`update technicians set status = 'approved' where id = ${dt}`;
    await sql`update jobs set status = 'cancelled' where assigned_technician_id = ${tech} and status in ('accepted', 'en_route', 'arrived')`;
    await sql`insert into jobs (id, customer_id, title, location, status, match_mode) values
      (${djob}, ${dc}, 'Demo job', 'SRID=4326;POINT(-122.03 37.33)'::geography, 'draft', 'customer_pick'),
      (${rjob}, ${cust}, 'Real job', 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'draft', 'customer_pick')`;
    await sql`update jobs set status = 'searching' where id in (${djob}, ${rjob})`;
    await playDemo(sql, now); // no demo accounts yet: does nothing
    expect((await sql`select is_online from technicians where id = ${dt}`)[0]!.is_online).toBe(false);

    await sql`update profiles set is_demo = true where id in (${dc}, ${dt})`;
    await playDemo(sql, now);
    const [c] = await sql<{ technician_id: string; distance_m: number }[]>`select technician_id, distance_m from find_candidate_technicians(${djob}::uuid)`;
    expect(c!.technician_id).toBe(dt);
    expect(Math.round(c!.distance_m)).toBe(2000);
    await sql`select create_job_offer(${djob}::uuid, ${dt}::uuid)`;
    await sql`select create_job_offer(${rjob}::uuid, ${tech}::uuid)`;
    await playDemo(sql); // normal speed: still ringing
    expect((await sql`select status from jobs where id = ${djob}`)[0]!.status).toBe('offered');
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      await playDemo(sql, now);
      seen.push((await sql`select status from jobs where id = ${djob}`)[0]!.status);
    }
    expect(seen).toEqual(['en_route', 'arrived', 'in_progress', 'pending_completion', 'pending_completion']);
    expect(await sql`select 1 from job_messages where job_id = ${djob} and sender_id = ${dt}`).toHaveLength(1);
    expect((await sql`select status from jobs where id = ${rjob}`)[0]!.status).toBe('offered');
  });
});
