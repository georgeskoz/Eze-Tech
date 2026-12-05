import type { ScoredCandidate, TechCandidate } from './types.js';

/** Weights agreed in the redesign: 35% skill, 25% ETA, 20% Bayesian rating, 10% reliability, 10% price. */
export const MATCH_WEIGHTS = {
  skill: 0.35,
  eta: 0.25,
  rating: 0.2,
  reliability: 0.1,
  price: 0.1,
} as const;

export interface MatchOptions {
  /** ETA at or under this scores 1. */
  etaBestMinutes?: number;
  /** ETA at or over this scores 0. */
  etaWorstMinutes?: number;
  /** Bayesian prior: platform mean rating and the weight (in reviews) given to it. */
  priorRating?: number;
  priorWeight?: number;
  /** Prior used for reliability when a tech has no history yet. */
  priorReliability?: number;
  /** Max extra score for techs who haven't had an offer in a while (keeps work spread out). */
  fairnessMaxBoost?: number;
  fairnessFullAfterMinutes?: number;
  /** Techs below this skill fit are excluded entirely. */
  minSkillFit?: number;
}

const DEFAULTS: Required<MatchOptions> = {
  etaBestMinutes: 10,
  etaWorstMinutes: 60,
  priorRating: 4.5,
  priorWeight: 10,
  priorReliability: 0.8,
  fairnessMaxBoost: 0.03,
  fairnessFullAfterMinutes: 120,
  minSkillFit: 0.5,
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Bayesian average on a 1..5 scale, mapped to 0..1. */
export function bayesianRating(avg: number | null, count: number, prior = DEFAULTS.priorRating, weight = DEFAULTS.priorWeight): number {
  const n = Math.max(0, count);
  const mean = n === 0 || avg == null ? prior : (prior * weight + avg * n) / (weight + n);
  return clamp01((mean - 1) / 4);
}

export function etaScore(eta: number, best = DEFAULTS.etaBestMinutes, worst = DEFAULTS.etaWorstMinutes): number {
  if (eta <= best) return 1;
  if (eta >= worst) return 0;
  return 1 - (eta - best) / (worst - best);
}

export function reliabilityScore(acceptance: number | null, completion: number | null, prior = DEFAULTS.priorReliability): number {
  const a = acceptance ?? prior;
  const c = completion ?? prior;
  // Completion matters more than accepting quickly.
  return clamp01(0.4 * a + 0.6 * c);
}

/** Cheapest in the candidate set scores 1, most expensive scores 0. */
export function priceScore(rate: number, minRate: number, maxRate: number): number {
  if (maxRate <= minRate) return 1;
  return clamp01(1 - (rate - minRate) / (maxRate - minRate));
}

export function scoreCandidates(candidates: TechCandidate[], opts: MatchOptions = {}): ScoredCandidate[] {
  const o = { ...DEFAULTS, ...opts };
  const eligible = candidates.filter((c) => c.skillFit >= o.minSkillFit);
  if (eligible.length === 0) return [];
  const rates = eligible.map((c) => c.hourlyRateCents);
  const minRate = Math.min(...rates);
  const maxRate = Math.max(...rates);

  return eligible
    .map((c) => {
      const skill = clamp01(c.skillFit);
      const eta = etaScore(c.etaMinutes, o.etaBestMinutes, o.etaWorstMinutes);
      const rating = bayesianRating(c.ratingAvg, c.ratingCount, o.priorRating, o.priorWeight);
      const reliability = reliabilityScore(c.acceptanceRate, c.completionRate, o.priorReliability);
      const price = priceScore(c.hourlyRateCents, minRate, maxRate);
      const idle = c.minutesSinceLastOffer ?? o.fairnessFullAfterMinutes;
      const fairnessBoost = o.fairnessMaxBoost * clamp01(idle / o.fairnessFullAfterMinutes);
      const score =
        MATCH_WEIGHTS.skill * skill +
        MATCH_WEIGHTS.eta * eta +
        MATCH_WEIGHTS.rating * rating +
        MATCH_WEIGHTS.reliability * reliability +
        MATCH_WEIGHTS.price * price +
        fairnessBoost;
      return { ...c, score, breakdown: { skill, eta, rating, reliability, price, fairnessBoost } };
    })
    .sort((a, b) => b.score - a.score || a.etaMinutes - b.etaMinutes);
}

/** Rough ETA from straight-line distance until the Routes API is wired in (Phase 2). */
export function estimateEtaMinutes(distanceMeters: number, avgSpeedKmh = 30, overheadMinutes = 5): number {
  // Road distance is typically ~1.3x straight-line in cities.
  const roadKm = (distanceMeters / 1000) * 1.3;
  return Math.round(overheadMinutes + (roadKm / avgSpeedKmh) * 60);
}
