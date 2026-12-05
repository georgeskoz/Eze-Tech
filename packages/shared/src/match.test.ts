import { describe, expect, it } from 'vitest';
import { bayesianRating, estimateEtaMinutes, etaScore, MATCH_WEIGHTS, scoreCandidates } from './match.js';
import type { TechCandidate } from './types.js';
import { canTransition } from './jobState.js';

const base: TechCandidate = {
  technicianId: 't',
  skillFit: 1,
  etaMinutes: 10,
  ratingAvg: 4.5,
  ratingCount: 10,
  acceptanceRate: 0.8,
  completionRate: 0.8,
  hourlyRateCents: 6000,
  minutesSinceLastOffer: 0,
};

describe('match score', () => {
  it('weights sum to 1', () => {
    const sum = Object.values(MATCH_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 10);
  });

  it('Bayesian rating pulls a single 5-star toward the prior', () => {
    const one = bayesianRating(5, 1);
    const many = bayesianRating(5, 200);
    expect(one).toBeLessThan(many);
    expect(bayesianRating(null, 0)).toBeCloseTo((4.5 - 1) / 4);
  });

  it('ETA score is 1 when close and 0 when far', () => {
    expect(etaScore(5)).toBe(1);
    expect(etaScore(60)).toBe(0);
    expect(etaScore(35)).toBeCloseTo(0.5);
  });

  it('ranks better skill fit ahead when everything else is equal', () => {
    const ranked = scoreCandidates([
      { ...base, technicianId: 'partial', skillFit: 0.6 },
      { ...base, technicianId: 'full', skillFit: 1 },
    ]);
    expect(ranked.map((r) => r.technicianId)).toEqual(['full', 'partial']);
  });

  it('drops techs below the minimum skill fit', () => {
    const ranked = scoreCandidates([{ ...base, technicianId: 'weak', skillFit: 0.2 }]);
    expect(ranked).toEqual([]);
  });

  it('a nearby tech can beat a slightly better rated far tech', () => {
    const ranked = scoreCandidates([
      { ...base, technicianId: 'far', etaMinutes: 50, ratingAvg: 5, ratingCount: 50 },
      { ...base, technicianId: 'near', etaMinutes: 8, ratingAvg: 4.6, ratingCount: 50 },
    ]);
    expect(ranked[0]!.technicianId).toBe('near');
  });

  it('fairness boost is small and only breaks near-ties', () => {
    const ranked = scoreCandidates([
      { ...base, technicianId: 'busy', minutesSinceLastOffer: 0 },
      { ...base, technicianId: 'idle', minutesSinceLastOffer: 240 },
    ]);
    expect(ranked[0]!.technicianId).toBe('idle');
    expect(ranked[0]!.breakdown.fairnessBoost).toBeLessThanOrEqual(0.03);
  });

  it('estimates ETA from distance', () => {
    expect(estimateEtaMinutes(0)).toBe(5);
    expect(estimateEtaMinutes(10_000)).toBe(31);
  });
});

describe('job state machine', () => {
  it('only technicians accept offers (admins can override)', () => {
    expect(canTransition('offered', 'accepted', 'technician')).toBe(true);
    expect(canTransition('offered', 'accepted', 'customer')).toBe(false);
  });
  it('terminal states cannot move', () => {
    expect(canTransition('cancelled', 'searching', 'admin')).toBe(false);
  });
});
