import { DISPATCH_DEFAULTS, estimateEtaMinutes, scoreCandidates, type ScoredCandidate } from '@eze/shared';
import type { Sql } from './client.js';

export interface DispatchConfig {
  offerTtlSeconds: number;
  searchRadiusKm: number;
  maxCandidates: number;
  maxOfferAttempts: number;
  /** Give up on a search with nobody available after this long. */
  searchTimeoutMinutes: number;
}

export const dispatchConfigFromEnv = (env = process.env): DispatchConfig => ({
  offerTtlSeconds: Number(env.OFFER_TTL_SECONDS ?? DISPATCH_DEFAULTS.offerTtlSeconds),
  searchRadiusKm: Number(env.DISPATCH_RADIUS_KM ?? DISPATCH_DEFAULTS.searchRadiusKm),
  maxCandidates: Number(env.DISPATCH_MAX_CANDIDATES ?? DISPATCH_DEFAULTS.maxCandidates),
  maxOfferAttempts: Number(env.DISPATCH_MAX_ATTEMPTS ?? DISPATCH_DEFAULTS.maxOfferAttempts),
  searchTimeoutMinutes: Number(env.DISPATCH_SEARCH_TIMEOUT_MINUTES ?? DISPATCH_DEFAULTS.searchTimeoutMinutes),
});

export interface RankedCandidate extends ScoredCandidate {
  fullName: string | null;
  /** null for remote support */
  distanceMeters: number | null;
}

interface CandidateRow {
  technician_id: string;
  full_name: string | null;
  distance_m: number | null;
  skill_fit: number;
  rating_avg: string | null;
  rating_count: number;
  acceptance_rate: number | null;
  completion_rate: number | null;
  minutes_since_last_offer: number | null;
}

/** Nearby, available, skilled techs for a job, best first. Used for the customer's pick list and for auto-match. */
export async function rankCandidates(sql: Sql, jobId: string, cfg: DispatchConfig): Promise<RankedCandidate[]> {
  const rows = await sql<CandidateRow[]>`
    select * from public.find_candidate_technicians(${jobId}::uuid, ${cfg.searchRadiusKm}, ${cfg.maxCandidates})`;
  const byId = new Map(rows.map((r) => [r.technician_id, r]));
  return scoreCandidates(
    rows.map((r) => ({
      technicianId: r.technician_id,
      skillFit: Number(r.skill_fit),
      etaMinutes: r.distance_m == null ? 0 : estimateEtaMinutes(Number(r.distance_m)),
      ratingAvg: r.rating_avg == null ? null : Number(r.rating_avg),
      ratingCount: r.rating_count,
      acceptanceRate: r.acceptance_rate,
      completionRate: r.completion_rate,
      minutesSinceLastOffer: r.minutes_since_last_offer,
    })),
  ).map((c) => ({ ...c, fullName: byId.get(c.technicianId)!.full_name, distanceMeters: byId.get(c.technicianId)!.distance_m == null ? null : Math.round(Number(byId.get(c.technicianId)!.distance_m)) }));
}

export interface OfferRow {
  id: string;
  job_id: string;
  technician_id: string;
  status: string;
  expires_at: Date;
}

/** Ring one specific tech (customer pick, or the auto-match winner). Null if the job isn't searching or the tech is busy. */
export async function ringTechnician(sql: Sql, jobId: string, c: RankedCandidate, rank: number, cfg: DispatchConfig): Promise<OfferRow | null> {
  const [row] = await sql<(OfferRow | { id: null })[]>`
    select * from public.create_job_offer(
      ${jobId}::uuid, ${c.technicianId}::uuid, ${cfg.offerTtlSeconds},
      ${c.score.toFixed(4)}::numeric, ${c.etaMinutes}, ${c.distanceMeters}, ${rank})`;
  return row && row.id ? (row as OfferRow) : null;
}

export type DispatchOutcome =
  | { kind: 'rang'; offer: OfferRow; candidate: RankedCandidate }
  | { kind: 'not_searching' }
  | { kind: 'customer_picks' }
  | { kind: 'gave_up'; reason: 'max_attempts' | 'no_candidates' }
  | { kind: 'waiting'; reason: 'no_candidates_yet' };

/**
 * One auto-match round: ring the best available tech. Called when a job starts searching, after a decline, or after
 * a ring expires. Safe to call concurrently: create_job_offer only succeeds while the job is 'searching'.
 */
export async function dispatchNext(sql: Sql, jobId: string, cfg: DispatchConfig, now = new Date()): Promise<DispatchOutcome> {
  const [job] = await sql<{ status: string; match_mode: string; offer_attempts: number; updated_at: Date; created_at: Date }[]>`
    select status, match_mode, offer_attempts, updated_at, created_at from public.jobs where id = ${jobId}::uuid`;
  if (!job || job.status !== 'searching') return { kind: 'not_searching' };
  if (job.match_mode === 'customer_pick') return { kind: 'customer_picks' };

  if (job.offer_attempts >= cfg.maxOfferAttempts) {
    await sql`update public.jobs set status = 'expired' where id = ${jobId}::uuid and status = 'searching'`;
    return { kind: 'gave_up', reason: 'max_attempts' };
  }

  const ranked = await rankCandidates(sql, jobId, cfg);
  for (const [i, c] of ranked.entries()) {
    const offer = await ringTechnician(sql, jobId, c, i + 1, cfg);
    if (offer) return { kind: 'rang', offer, candidate: c };
    // tech got rung by another job in the meantime, try the next one
  }
  if (ranked.length === 0 && now.getTime() - job.created_at.getTime() > cfg.searchTimeoutMinutes * 60_000) {
    await sql`update public.jobs set status = 'expired' where id = ${jobId}::uuid and status = 'searching'`;
    return { kind: 'gave_up', reason: 'no_candidates' };
  }
  return { kind: 'waiting', reason: 'no_candidates_yet' };
}

/** Expire stale rings; returns job ids that went back to searching. */
export async function expireOffers(sql: Sql): Promise<string[]> {
  const rows = await sql<{ id: string }[]>`select x as id from public.expire_job_offers() x`;
  return rows.map((r) => r.id);
}

/** Auto-match jobs that are searching with no live ring (catches missed notifications). */
export async function findStalledAutoJobs(sql: Sql, limit = 50): Promise<string[]> {
  const rows = await sql<{ id: string }[]>`
    select j.id from public.jobs j
    where j.status = 'searching' and j.match_mode = 'auto'
    order by j.updated_at
    limit ${limit}`;
  return rows.map((r) => r.id);
}
