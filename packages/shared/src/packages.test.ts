import { describe, expect, it } from 'vitest';
import { packageStage, pricePackage } from './packages.js';

const rate = { base_cents: 899, included_km: 3, per_km_cents: 110, medium_cents: 300, large_cents: 700, express_cents: 400, return_percent: 50 };

describe('package price', () => {
  it('a short standard trip with a small package is just the base price', () => {
    const p = pricePackage(rate, { distanceKm: 2.4, size: 'small', speed: 'standard' });
    expect(p).toEqual({ lines: [{ code: 'base', amount_cents: 899 }], deliveryCents: 899, returnFeeCents: 450 });
  });
  it('adds distance past the included kilometres, size and express', () => {
    const p = pricePackage(rate, { distanceKm: 8.5, size: 'large', speed: 'express' });
    expect(p.lines.map((l) => l.amount_cents)).toEqual([899, 605, 700, 400]);
    expect(p.deliveryCents).toBe(2604);
    expect(p.returnFeeCents).toBe(1302);
  });
});

describe('package stage', () => {
  const at = (status: string, x = {}) => packageStage({ status, at_dropoff_at: null, failed_at: null, outcome: null, ...x });
  it('reads job statuses the way a delivery goes', () => {
    expect(at('offered')).toBe('searching');
    expect(at('en_route')).toBe('to_pickup');
    expect(at('in_progress')).toBe('on_the_way');
    expect(at('in_progress', { at_dropoff_at: new Date() })).toBe('at_dropoff');
    expect(at('in_progress', { at_dropoff_at: new Date(), failed_at: new Date() })).toBe('returning');
    expect(at('paid', { outcome: 'delivered' })).toBe('delivered');
    expect(at('reviewed', { outcome: 'returned' })).toBe('returned');
  });
});
