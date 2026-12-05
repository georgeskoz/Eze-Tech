/**
 * Business placeholders. TODO(georges): confirm before launch.
 * - Cities/markets and prices live in the database (markets, service_prices) and are edited in the admin portal.
 * - LAUNCH_CITY: default map centre only (Ottawa).
 * - Commission percent: platform_settings.commission_percent (placeholder 20).
 */
export const LAUNCH_CITY = {
  key: 'LAUNCH_CITY_TBD',
  displayName: 'Ottawa',
  center: { lat: 45.4215, lng: -75.6972 },
  timezone: 'America/Toronto',
  currency: 'CAD',
} as const;

/** Categories, services and flat prices live in the database (supabase/seed.sql) and are edited in the admin portal. */

export const DISPATCH_DEFAULTS = {
  offerTtlSeconds: 30,
  searchRadiusKm: 25,
  maxCandidates: 10,
  /** How many techs to ring, one at a time, before giving up on auto-match. */
  maxOfferAttempts: 5,
  searchTimeoutMinutes: 15,
} as const;
