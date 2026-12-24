/** Send a package: the choices and rules shared by the server, the apps and the admin portal. */

/** Changes whenever the package rules shown in the app change. The server refuses an order that agreed to other rules. */
export const PACKAGE_TERMS_VERSION = 'draft-2026-12-23';

export const PACKAGE_SIZES = ['envelope', 'small', 'medium', 'large'] as const;
export type PackageSize = (typeof PACKAGE_SIZES)[number];
/** Heaviest package allowed for each size. Anything medium, large or over 5 kg needs a car. */
export const PACKAGE_MAX_KG: Record<PackageSize, number> = { envelope: 1, small: 5, medium: 15, large: 23 };

export const PACKAGE_CATEGORIES = ['documents', 'clothing', 'electronics', 'household', 'food', 'gift', 'other'] as const;
export type PackageCategory = (typeof PACKAGE_CATEGORIES)[number];

export type PackageDirection = 'sending' | 'receiving';
export const PACKAGE_PLACES = ['house', 'apartment', 'office', 'hotel', 'other'] as const;
export type PackagePlace = (typeof PACKAGE_PLACES)[number];
export type PickupMethod = 'curb' | 'door';
/** curb = meet the courier outside, door = hand it over at the door, leave = leave it there with a photo. */
export type DropoffMethod = 'curb' | 'door' | 'leave';
export type PackageSpeed = 'express' | 'standard';

export const PACKAGE_REFUSE_REASONS = ['prohibited', 'not_sealed', 'too_big', 'not_ready', 'nobody_there', 'other'] as const;
export type PackageRefuseReason = (typeof PACKAGE_REFUSE_REASONS)[number];
export const PACKAGE_FAIL_REASONS = ['nobody_there', 'refused', 'wrong_address', 'no_access', 'unsafe', 'other'] as const;
export type PackageFailReason = (typeof PACKAGE_FAIL_REASONS)[number];

export const MAX_PIN_ATTEMPTS = 5;

/** Where a package is, in one word, for every screen. */
export type PackageStage =
  | 'draft' | 'searching' | 'accepted' | 'to_pickup' | 'at_pickup' | 'on_the_way' | 'at_dropoff' | 'returning'
  | 'delivered' | 'returned' | 'cancelled' | 'expired';

export function packageStage(p: { status: string; at_dropoff_at: unknown; failed_at: unknown; outcome: string | null }): PackageStage {
  switch (p.status) {
    case 'draft':
    case 'cancelled':
    case 'expired':
    case 'accepted':
      return p.status;
    case 'searching':
    case 'offered':
      return 'searching';
    case 'en_route':
      return 'to_pickup';
    case 'arrived':
      return 'at_pickup';
    case 'in_progress':
      return p.failed_at ? 'returning' : p.at_dropoff_at ? 'at_dropoff' : 'on_the_way';
    default:
      return p.outcome === 'returned' ? 'returned' : 'delivered';
  }
}

export interface PackageRate {
  base_cents: number;
  included_km: number;
  per_km_cents: number;
  medium_cents: number;
  large_cents: number;
  express_cents: number;
  return_percent: number;
}
export type PackagePriceCode = 'base' | 'distance' | 'size' | 'express';
export interface PackagePrice {
  lines: { code: PackagePriceCode; amount_cents: number }[];
  deliveryCents: number;
  /** Price of the trip back if the delivery fails. */
  returnFeeCents: number;
}

/** Price before tax and tip: a base that includes the first kilometres, then distance, size and express. */
export function pricePackage(rate: PackageRate, trip: { distanceKm: number; size: PackageSize; speed: PackageSpeed }): PackagePrice {
  const all: PackagePrice['lines'] = [
    { code: 'base', amount_cents: rate.base_cents },
    { code: 'distance', amount_cents: Math.round(Math.max(0, trip.distanceKm - Number(rate.included_km)) * rate.per_km_cents) },
    { code: 'size', amount_cents: trip.size === 'large' ? rate.large_cents : trip.size === 'medium' ? rate.medium_cents : 0 },
    { code: 'express', amount_cents: trip.speed === 'express' ? rate.express_cents : 0 },
  ];
  const lines = all.filter((l) => l.code === 'base' || l.amount_cents > 0);
  const deliveryCents = lines.reduce((s, l) => s + l.amount_cents, 0);
  return { lines, deliveryCents, returnFeeCents: Math.round((deliveryCents * rate.return_percent) / 100) };
}

/** Only a car can take medium, large or heavy packages. */
export const needsCar = (size: PackageSize, weightKg: number) => size === 'medium' || size === 'large' || weightKg > 5;

/** Road distance estimated from the straight line, in km with one decimal. */
export const roadKm = (straightMeters: number) => Math.round(((straightMeters * 1.3) / 1000) * 10) / 10;
