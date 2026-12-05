/**
 * Business placeholders. TODO(georges): confirm before launch.
 * - LAUNCH_CITY: not decided yet. Seed data uses Montreal-area coordinates.
 * - STARTING_CATEGORIES: not decided yet. These are suggestions only.
 */
export const LAUNCH_CITY = {
  key: 'LAUNCH_CITY_TBD',
  displayName: 'Launch city (TBD)',
  center: { lat: 45.5019, lng: -73.5674 },
  timezone: 'America/Toronto',
  currency: 'CAD',
} as const;

export const STARTING_CATEGORIES_PLACEHOLDER = [
  { slug: 'computers', name: 'Computers & laptops' },
  { slug: 'phones-tablets', name: 'Phones & tablets' },
  { slug: 'home-network', name: 'Home Wi-Fi & networking' },
  { slug: 'smart-home-tv', name: 'Smart home & TV' },
  { slug: 'printers', name: 'Printers & peripherals' },
  { slug: 'software-accounts', name: 'Software, email & accounts' },
] as const;

export const DISPATCH_DEFAULTS = {
  offerTtlSeconds: 30,
  searchRadiusKm: 25,
  maxCandidates: 10,
  /** How many techs to ring, one at a time, before giving up on auto-match. */
  maxOfferAttempts: 5,
  searchTimeoutMinutes: 15,
} as const;
