import type {
  DropoffMethod, JobStatus, PackageCategory, PackageDirection, PackageFailReason, PackagePlace, PackagePriceCode, PackageRefuseReason,
  PackageSize, PackageSpeed, PackageStage, PickupMethod,
} from '@eze/shared';

/** Send a package: what the API sends back, and the words the apps and the admin portal use for it. */

export interface PackageSpot {
  lat: number;
  lng: number;
  countryCode?: string;
  regionCode?: string;
}
export interface PackageConfig {
  available: boolean;
  currency: string;
  fromCents: number | null;
  maxKm: number | null;
  maxValueCents: number | null;
  returnPercent: number | null;
  waitMinutes: number;
  termsVersion: string;
  rate: { base_cents: number; included_km: number; per_km_cents: number; medium_cents: number; large_cents: number; express_cents: number } | null;
}
export interface PackageOption {
  speed: PackageSpeed;
  lines: { code: PackagePriceCode; amount_cents: number }[];
  deliveryCents: number;
  returnFeeCents: number;
  taxes: { name: string; rate: string | number; amount_cents: number }[];
  taxCents: number;
  /** Price + tax, before the tip. */
  totalCents: number;
  /** What it costs if it can't be delivered and comes back. */
  returnTotalCents: number;
  deliverBy: string;
}
export interface PackageQuote {
  currency: string;
  distanceKm: number;
  /** null when no courier is free nearby right now. */
  courierMinutes: number | null;
  needsCar: boolean;
  maxValueCents: number;
  options: PackageOption[];
}
interface NewEnd extends PackageSpot {
  address: string;
  unit?: string;
  place: PackagePlace;
  name: string;
  phone: string;
  instructions?: string;
}
export interface NewPackage {
  direction: PackageDirection;
  pickup: NewEnd & { method: PickupMethod };
  dropoff: NewEnd & { method: DropoffMethod };
  pinRequired: boolean;
  size: PackageSize;
  weightKg: number;
  category: PackageCategory;
  contents: string;
  declaredValueCents: number;
  photoPath?: string;
  speed: PackageSpeed;
  tipCents: number;
  expectedTotalCents: number;
  sealedConfirmed: true;
  termsVersion: string;
  organizationId?: string;
}

export interface PackageEnd<M> {
  address: string;
  lat: number;
  lng: number;
  place: PackagePlace;
  method: M;
  /** Hidden from the courier once the delivery is over. */
  name: string | null;
  phone: string | null;
  unit: string | null;
  instructions: string | null;
}
export type PackagePhotoKind = 'package' | 'pickup' | 'dropoff' | 'problem' | 'return';
interface PackageBase {
  id: string;
  status: JobStatus;
  stage: PackageStage;
  direction: PackageDirection;
  currency: string;
  pickup: PackageEnd<PickupMethod>;
  dropoff: PackageEnd<DropoffMethod>;
  size: PackageSize;
  weightKg: number;
  category: PackageCategory;
  contents: string;
  declaredValueCents: number;
  speed: PackageSpeed;
  distanceKm: number;
  deliverBy: string;
  tipCents: number;
  pinRequired: boolean;
  createdAt: string;
  acceptedAt: string | null;
  pickedUpAt: string | null;
  atDropoffAt: string | null;
  failedAt: string | null;
  failReason: PackageFailReason | null;
  finishedAt: string | null;
  outcome: 'delivered' | 'returned' | null;
  pinConfirmed: boolean;
  /** When "nobody is there" can be reported. */
  waitUntil: string | null;
  waitMinutes: number;
  photos: { kind: PackagePhotoKind; storage_path: string; created_at: string }[];
}
export interface CourierPackage extends PackageBase {
  view: 'courier';
  payoutCents: number;
  pinAttemptsLeft: number;
}
export interface CustomerPackage extends PackageBase {
  view: 'customer' | 'admin';
  pin: string | null;
  pinLocked: boolean;
  trackingUrl: string;
  receivedBy: string | null;
  failNote: string | null;
  paymentStatus: string;
  hasReview: boolean;
  cancelReason: string | null;
  cancelledByCourier: boolean;
  priceLines: { code: PackagePriceCode; amount_cents: number }[];
  deliveryCents: number;
  returnFeeCents: number;
  taxes: { name: string; rate: string | number; amount_cents: number }[];
  taxCents: number;
  totalCents: number;
  courier: { id: string; name: string | null; avatarUrl: string | null; ratingAvg: number | null; ratingCount: number; transportMode: string | null; vehicleText: string | null } | null;
  live: { to: 'pickup' | 'dropoff'; lat: number; lng: number; distanceKm: number; etaMinutes: number; updatedAt: string } | null;
}
export interface AdminPackage extends CustomerPackage {
  finishDistanceM: number | null;
  pinAttempts: number;
  closedByAdmin: boolean;
  contactsErased: boolean;
  messages: { kind: string; status: 'sending' | 'sent' | 'failed'; created_at: string }[];
}
/** What a ringing courier sees: enough to decide, no names, phones or unit numbers. */
export interface OfferedPackage {
  dropoff_address: string;
  distance_km: number;
  size: PackageSize;
  weight_kg: number;
  category: PackageCategory;
  speed: PackageSpeed;
  deliver_by: string;
  dropoff_method: DropoffMethod;
  tip_cents: number;
}
export interface CourierSetup {
  offers: boolean;
  requested_at: string | null;
  approved_at: string | null;
  note: string | null;
  status: string;
  transport_mode: string | null;
  vehicle_text: string | null;
  has_licence: boolean;
  has_insurance: boolean;
  termsVersion: string;
}

export type AdminPackagesView = 'active' | 'attention' | 'done' | 'all';
export interface AdminPackageRow {
  id: string;
  status: JobStatus;
  currency: string;
  price_cents: number;
  tip_cents: number;
  created_at: string;
  updated_at: string;
  direction: PackageDirection;
  speed: PackageSpeed;
  size: PackageSize;
  distance_km: number;
  pickup_address: string;
  dropoff_address: string;
  deliver_by: string;
  at_dropoff_at: string | null;
  failed_at: string | null;
  fail_reason: PackageFailReason | null;
  outcome: 'delivered' | 'returned' | null;
  finished_at: string | null;
  customer_name: string | null;
  courier_name: string | null;
  late: boolean;
  pin_locked: boolean;
  disputed: boolean;
}
export interface PackageSettings {
  enabled: boolean;
  waitMinutes: number;
  standardHours: number;
}
export interface AdminPackageRate {
  market_id: string;
  name: string;
  kind: 'city' | 'country';
  country_code: string;
  currency: string;
  has_rate: boolean;
  is_active: boolean | null;
  base_cents: number | null;
  included_km: number | null;
  per_km_cents: number | null;
  medium_cents: number | null;
  large_cents: number | null;
  express_cents: number | null;
  return_percent: number | null;
  max_km: number | null;
  max_value_cents: number | null;
}
export interface PackageSetup {
  settings: PackageSettings;
  rates: AdminPackageRate[];
}
export interface PackageRateInput {
  isActive: boolean;
  baseCents: number;
  includedKm: number;
  perKmCents: number;
  mediumCents: number;
  largeCents: number;
  expressCents: number;
  returnPercent: number;
  maxKm: number;
  maxValueCents: number;
}
export interface AdminCourierRow {
  id: string;
  full_name: string | null;
  phone: string | null;
  status: string;
  offers_delivery: boolean;
  delivery_requested_at: string;
  delivery_approved_at: string | null;
  delivery_note: string | null;
  transport_mode: string | null;
  vehicle_text: string | null;
  documents: { id: string; kind: 'drivers_licence' | 'insurance'; status: 'submitted' | 'accepted' | 'rejected' }[] | null;
  delivered: number;
}

// ---------- words (each label is translated with t() where it is shown) ----------

type Labels<K extends string> = Record<K, { label: string; detail?: string }>;

export const PACKAGE_SIZE_INFO: Labels<PackageSize> = {
  envelope: { label: 'Envelope' },
  small: { label: 'Small (shoebox)' },
  medium: { label: 'Medium (carry-on bag)' },
  large: { label: 'Large (fits in a car trunk)' },
};
export const PACKAGE_CATEGORY_INFO: Labels<PackageCategory> = {
  documents: { label: 'Documents' },
  clothing: { label: 'Clothing' },
  electronics: { label: 'Electronics' },
  household: { label: 'Household' },
  food: { label: 'Food' },
  gift: { label: 'Gift' },
  other: { label: 'Other' },
};
export const PACKAGE_PLACE_INFO: Labels<PackagePlace> = {
  house: { label: 'House' },
  apartment: { label: 'Apartment' },
  office: { label: 'Office' },
  hotel: { label: 'Hotel' },
  other: { label: 'Other' },
};
export const PICKUP_METHOD_INFO: Labels<PickupMethod> = {
  curb: { label: 'Meet outside' },
  door: { label: 'Pick up at the door' },
};
export const DROPOFF_METHOD_INFO: Labels<DropoffMethod> = {
  curb: { label: 'Meet outside' },
  door: { label: 'Meet at the door' },
  leave: { label: 'Leave at the door' },
};
export const PACKAGE_SPEED_INFO: Labels<PackageSpeed> = {
  express: { label: 'Express' },
  standard: { label: 'Standard' },
};
export const PACKAGE_STAGE_INFO: Labels<PackageStage> = {
  draft: { label: 'Not sent yet' },
  searching: { label: 'Finding a courier' },
  accepted: { label: 'Courier found' },
  to_pickup: { label: 'Courier going to the pickup' },
  at_pickup: { label: 'Courier at the pickup' },
  on_the_way: { label: 'On the way to the drop-off' },
  at_dropoff: { label: 'Courier at the drop-off' },
  returning: { label: 'Coming back to the pickup address' },
  delivered: { label: 'Delivered' },
  returned: { label: 'Returned' },
  cancelled: { label: 'Cancelled' },
  expired: { label: 'No courier was available' },
};
export const PACKAGE_REFUSE_INFO: Labels<PackageRefuseReason> = {
  prohibited: { label: "It has something we can't carry" },
  not_sealed: { label: "It isn't sealed or packed safely" },
  too_big: { label: 'It is bigger or heavier than ordered' },
  not_ready: { label: "It isn't ready" },
  nobody_there: { label: 'Nobody was there to hand it over' },
  other: { label: 'Something else' },
};
export const PACKAGE_FAIL_INFO: Labels<PackageFailReason> = {
  nobody_there: { label: 'Nobody answers' },
  refused: { label: "They don't want the package" },
  wrong_address: { label: 'The address is wrong' },
  no_access: { label: "I can't get to the door" },
  unsafe: { label: "It isn't safe" },
  other: { label: 'Something else' },
};
export const PACKAGE_PRICE_INFO: Labels<PackagePriceCode> = {
  base: { label: 'Base price' },
  distance: { label: 'Distance' },
  size: { label: 'Bigger package' },
  express: { label: 'Express' },
};
export const PACKAGE_PHOTO_INFO: Labels<PackagePhotoKind> = {
  package: { label: 'Your photo' },
  pickup: { label: 'At the pickup' },
  dropoff: { label: 'At the drop-off' },
  problem: { label: 'The problem' },
  return: { label: 'Returned' },
};

/** Never allowed in a package. The full rules are in docs/legal/terms-packages.md (draft, for the lawyer). */
export const PROHIBITED_ITEMS: { label: string }[] = [
  { label: 'Alcohol, tobacco, vaping products and cannabis' },
  { label: 'Medication, drugs and medical samples' },
  { label: 'Weapons, ammunition, fireworks and explosives' },
  { label: 'Fuel, gas cylinders, chemicals and anything that can burn, leak or hurt someone' },
  { label: 'Loose or damaged lithium batteries' },
  { label: 'Cash, gift cards, bank cards, jewellery and other valuables' },
  { label: 'Passports, ID cards and anything that cannot be replaced' },
  { label: 'People, animals and human remains' },
  { label: 'Food that must stay cold or hot' },
  { label: 'Stolen, counterfeit or illegal goods' },
];
