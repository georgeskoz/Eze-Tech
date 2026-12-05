/**
 * Integration test against a real Postgres with the migrations applied.
 * Runs only when TEST_DATABASE_URL is set (see supabase/tests/run-local.sh, which prepares one).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSql, dispatchNext, expireOffers, rankCandidates, type Sql } from './index.js';

const url = process.env.TEST_DATABASE_URL;
const cfg = { offerTtlSeconds: 30, searchRadiusKm: 25, maxCandidates: 10, maxOfferAttempts: 3, searchTimeoutMinutes: 15 };

describe.skipIf(!url)('auto-match dispatch', () => {
  let sql: Sql;
  const job = '00000000-0000-0000-0000-000000000c01';
  const near = '00000000-0000-0000-0000-00000000d001';
  const far = '00000000-0000-0000-0000-00000000d002';

  beforeAll(async () => {
    sql = createSql(url, { max: 2, onnotice: () => {} });
    await sql`insert into auth.users (id, raw_user_meta_data) values
      ('00000000-0000-0000-0000-00000000c0c0', '{"full_name":"Cust"}'),
      (${near}, '{"role":"technician","full_name":"Near"}'),
      (${far}, '{"role":"technician","full_name":"Farther"}')`;
    await sql`update technicians set status = 'approved', is_online = true, last_location_at = now(),
      last_location = case id when ${near}::uuid then 'SRID=4326;POINT(-73.5675 45.5020)'::geography
                              else 'SRID=4326;POINT(-73.6400 45.5400)'::geography end
      where id in (${near}, ${far})`;
    await sql`insert into jobs (id, customer_id, title, location, status, match_mode)
      values (${job}, '00000000-0000-0000-0000-00000000c0c0', 'Laptop will not boot',
              'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'searching', 'auto')`;
  });
  afterAll(async () => {
    await sql?.end();
  });

  it('ranks the nearer tech first', async () => {
    const ranked = await rankCandidates(sql, job, cfg);
    expect(ranked.map((r) => r.technicianId)).toEqual([near, far]);
    expect(ranked[0]!.etaMinutes).toBeLessThan(ranked[1]!.etaMinutes);
  });

  it('rings the best tech, then cascades after expiry, then gives up', async () => {
    const first = await dispatchNext(sql, job, cfg);
    expect(first.kind).toBe('rang');
    if (first.kind !== 'rang') return;
    expect(first.offer.technician_id).toBe(near);
    expect((await dispatchNext(sql, job, cfg)).kind).toBe('not_searching');

    await sql`update job_offers set expires_at = now() - interval '1 second' where id = ${first.offer.id}`;
    expect(await expireOffers(sql)).toEqual([job]);

    const second = await dispatchNext(sql, job, cfg);
    expect(second.kind === 'rang' && second.offer.technician_id).toBe(far);

    await sql`select public.decline_job_offer(${second.kind === 'rang' ? second.offer.id : ''}::uuid, ${far}::uuid, 'busy')`;
    expect(await dispatchNext(sql, job, cfg)).toEqual({ kind: 'waiting', reason: 'no_candidates_yet' });
    // after the search timeout with nobody available, the job expires
    expect(await dispatchNext(sql, job, cfg, new Date(Date.now() + 16 * 60_000))).toEqual({ kind: 'gave_up', reason: 'no_candidates' });
  });

  it('two concurrent dispatch rounds ring only one tech', async () => {
    const job2 = '00000000-0000-0000-0000-000000000c02';
    await sql`insert into jobs (id, customer_id, title, location, status, match_mode)
      values (${job2}, '00000000-0000-0000-0000-00000000c0c0', 'Printer', 'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'searching', 'auto')`;
    const results = await Promise.all([dispatchNext(sql, job2, cfg), dispatchNext(sql, job2, cfg)]);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from job_offers where job_id = ${job2} and status = 'ringing'`;
    expect(n).toBe(1);
    expect(results.filter((r) => r.kind === 'rang')).toHaveLength(1);
  });
});
