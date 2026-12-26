import type { DeliveryMode, JobStatus, MatchMode } from '@eze/shared';
import type { InvoiceRow } from './invoice.js';
import { i18n, locale, t } from './i18n.js';
export type { DeliveryMode, JobStatus, MatchMode } from '@eze/shared';
export * from './invoice.js';
export * from './i18n.js';

/** Brand colours carried over from the 2019 apps. */
export const BRAND = {
  yellow: '#EFCE2D',
  green: '#4B9745',
  ink: '#1C1C1E',
  muted: '#6B7280',
  surface: '#FFFFFF',
  background: '#F7F7F5',
  danger: '#C2410C',
} as const;

/** Why someone reports the other person from the job chat. */
export const REPORT_REASONS = [
  { value: 'abuse', label: 'Insults, threats or harassment' },
  { value: 'sexual', label: 'Sexual or inappropriate messages' },
  { value: 'scam', label: 'Scam or asking to pay outside the app' },
  { value: 'other', label: 'Something else' },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]['value'];

export class ApiError extends Error {
  constructor(public status: number, message: string, public body?: unknown) {
    super(message);
  }
}

export interface Service {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  deliveryModes: DeliveryMode[];
  estimatedMinutes: number | null;
}
export interface Category {
  id: string;
  slug: string;
  name: string;
  icon: string | null;
  services: Service[];
}

export interface Market {
  id: string;
  slug: string;
  name: string;
  kind: 'city' | 'country';
  country_code: string;
  region: string | null;
  currency: string;
}
export interface Catalog {
  /** null when Eze-Tech doesn't operate where the customer is yet */
  market: Market | null;
  categories: Category[];
  /** Sales taxes added on top of the flat price here, e.g. GST 5 + QST 9.975 */
  taxes: { name: string; rate: string | number }[];
}

export interface LegalDocument {
  id: string;
  kind: 'terms_customer' | 'terms_technician' | 'privacy';
  language: string;
  version: string;
  title: string;
  url: string | null;
}

export interface Organization {
  id: string;
  legal_name: string;
  role: 'owner' | 'member';
  can_request: boolean;
}

export const formatPrice = (cents: number | null | undefined, currency = 'cad') =>
  cents == null ? '' : new Intl.NumberFormat(locale(), { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);

export interface Job {
  id: string;
  status: JobStatus;
  match_mode: MatchMode;
  delivery_mode: DeliveryMode;
  service_id: string | null;
  price_cents: number | null;
  currency: string;
  payment_status: string;
  title: string;
  description: string | null;
  assigned_technician_id: string | null;
  lat: number | null;
  lng: number | null;
  /** The customer already rated this job. */
  has_review: boolean;
  created_at: string;
  /** The technician's finishing report. */
  completion_outcome?: CompletionOutcome | null;
  completion_notes?: string | null;
  /** How many times a technician handed this job back (the customer is then asked to pick again). */
  handback_count?: number;
}

/** What the customer sees about their technician. live is only set while an on-site tech is on the way. */
export interface Tracking {
  technician: { id: string; name: string | null; avatarUrl: string | null; ratingAvg: number | null; ratingCount: number; jobsCompleted: number } | null;
  live: { lat: number; lng: number; distanceKm: number | null; etaMinutes: number | null; updatedAt: string } | null;
}

/** The technician's job in progress. */
export interface ActiveJob {
  id: string;
  status: JobStatus;
  title: string;
  description: string | null;
  ai_summary: string | null;
  delivery_mode: DeliveryMode;
  address_text: string | null;
  lat: number | null;
  lng: number | null;
  price_cents: number | null;
  currency: string;
  payout_cents: number | null;
  customer_first_name: string | null;
  business_name: string | null;
  accepted_at?: string | null;
  /** Until then the technician can read the job, message the customer, and hand it back without it counting against them. */
  review_until?: string | null;
}

/** Why a technician hands a job back. */
export type HandBackReason = 'cant_fix' | 'not_my_skills' | 'cant_get_there' | 'customer_unreachable' | 'other';
export const HANDBACK_REASONS: { value: HandBackReason; label: string }[] = [
  { value: 'cant_fix', label: "I can't fix this problem" },
  { value: 'not_my_skills', label: "It's not in my skills" },
  { value: 'cant_get_there', label: "I can't get there in time" },
  { value: 'customer_unreachable', label: "I can't reach the customer" },
  { value: 'other', label: 'Something else' },
];

/** What the AI helper suggests before booking. */
export interface TriageSuggestion {
  summary: string;
  self_help_steps: string[];
  service_slug: string | null;
  delivery_mode: DeliveryMode | null;
  safety_warning: string | null;
  service: { id: string; slug: string; name: string; priceCents: number | null; currency: string | null; deliveryModes: DeliveryMode[] } | null;
}

export type DocumentKind = 'government_id' | 'certification' | 'insurance' | 'police_check' | 'resume' | 'drivers_licence' | 'other';
/** Which government ID a technician uploaded, by country. */
export type IdType = 'passport' | 'citizenship_card' | 'pr_card' | 'work_permit' | 'green_card' | 'us_passport' | 'ead_card' | 'other';
export const ID_TYPES: { value: IdType; label: string; country: 'CA' | 'US' | 'any'; twoSides: boolean }[] = [
  { value: 'passport', label: 'Canadian passport', country: 'CA', twoSides: false },
  { value: 'citizenship_card', label: 'Citizenship card or certificate', country: 'CA', twoSides: true },
  { value: 'pr_card', label: 'Permanent resident (PR) card', country: 'CA', twoSides: true },
  { value: 'work_permit', label: 'Work permit', country: 'CA', twoSides: false },
  { value: 'us_passport', label: 'US passport', country: 'US', twoSides: false },
  { value: 'green_card', label: 'Green card (permanent resident)', country: 'US', twoSides: true },
  { value: 'ead_card', label: 'Employment authorization card (EAD)', country: 'US', twoSides: true },
  { value: 'other', label: 'Another ID', country: 'any', twoSides: true },
];
export type TechnicianStatus = 'pending_review' | 'approved' | 'suspended' | 'rejected';

export interface SkillCategory {
  id: string;
  slug: string;
  name: string;
  skills: { id: string; slug: string; name: string }[];
}

/** A technician's profile as they (or an admin) see it, with skills, documents and review status. */
export interface TechnicianProfile {
  id: string;
  status: TechnicianStatus;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  bio: string | null;
  offers_onsite: boolean;
  offers_remote: boolean;
  service_radius_km: number;
  submitted_at: string | null;
  review_note: string | null;
  rating_avg: number | null;
  rating_count: number;
  jobs_completed: number;
  is_online: boolean;
  created_at: string;
  transport_mode: TransportMode | null;
  vehicle_text: string | null;
  skills: { skill_id: string; slug: string; name: string; category: string; proficiency: number; verified: boolean }[];
  /** Required documents still missing before an admin can approve (plain-language list). */
  missing_documents: string[];
  documents: { id: string; kind: DocumentKind; file_name: string | null; storage_path: string; status: 'submitted' | 'accepted' | 'rejected'; reviewer_note: string | null; created_at: string; id_type?: IdType | null; side?: 'front' | 'back' | null }[];
  avatar_url?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  adult_confirmed_at?: string | null;
  home_country_code?: 'CA' | 'US' | null;
  home_region_code?: string | null;
  home_city?: string | null;
  home_street?: string | null;
  home_postal_code?: string | null;
  tax_registered?: boolean;
  gst_hst_number?: string | null;
  qst_number?: string | null;
  business_name?: string | null;
}

export interface TechnicianProfileInput {
  fullName?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  adultConfirmed?: boolean;
  homeAddress?: { countryCode: 'CA' | 'US'; regionCode: string; city: string; street: string; postalCode: string };
  tax?: { registered: boolean; gstHstNumber?: string; qstNumber?: string; businessName?: string };
  bio?: string;
  offersOnsite: boolean;
  offersRemote: boolean;
  serviceRadiusKm: number;
  skills: { skillId: string; proficiency: number }[];
  transportMode?: TransportMode | null;
  vehicleText?: string;
}
export type TransportMode = 'car' | 'motorcycle' | 'bicycle' | 'transit' | 'walk';
export type CompletionOutcome = 'repaired' | 'not_repairable' | 'upgraded' | 'parts_needed' | 'other';
/** The technician's finishing report, as shown to both sides. */
export const COMPLETION_OUTCOMES: { value: CompletionOutcome; label: string }[] = [
  { value: 'repaired', label: 'Repaired' },
  { value: 'not_repairable', label: "Can't be repaired" },
  { value: 'upgraded', label: 'Upgraded' },
  { value: 'parts_needed', label: 'Parts needed' },
  { value: 'other', label: 'Something else' },
];
/** Home screen numbers for the technician. */
export interface TechnicianStats {
  completed: number;
  active: number;
  week_cents: number;
  paid_cents: number;
  waiting_cents: number;
  currency: string;
  rating_avg: number | null;
  rating_count: number;
  full_name: string | null;
  bio: string | null;
}
/** A row of the technician's My jobs list. transfer_status 'done' = payout sent. */
export interface TechnicianJobRow {
  id: string;
  status: JobStatus;
  title: string;
  delivery_mode: DeliveryMode;
  currency: string;
  created_at: string;
  completed_at: string | null;
  customer_first_name: string | null;
  payout_cents: number | null;
  transfer_status: 'none' | 'waiting' | 'done' | 'failed';
  rating: number | null;
}
/** One of the technician's jobs in full. */
export interface TechnicianJobDetail extends ActiveJob {
  accepted_at: string | null;
  completed_at: string | null;
  created_at: string;
  completion_outcome: CompletionOutcome | null;
  completion_notes: string | null;
  transfer_status: 'none' | 'waiting' | 'done' | 'failed';
  issues: string[];
  customer_rating: number | null;
  customer_jobs: number;
  my_rating_of_customer: number | null;
  customer_rating_of_me: number | null;
}

export const DOCUMENT_KINDS: { kind: DocumentKind; label: string }[] = [
  { kind: 'government_id', label: 'Government ID showing you can work in Canada or the USA (required)' },
  { kind: 'certification', label: 'Certification or diploma' },
  { kind: 'insurance', label: 'Liability insurance' },
  { kind: 'police_check', label: 'Police background check (required)' },
  { kind: 'resume', label: 'Resume (CV)' },
  { kind: 'drivers_licence', label: "Driver's licence" },
  { kind: 'other', label: 'Other' },
];

export interface TechnicianHistoryItem {
  id: string;
  status: JobStatus;
  title: string;
  delivery_mode: DeliveryMode;
  completed_at: string | null;
  currency: string;
  payout_cents: number | null;
  rating: number | null;
}

export interface Candidate {
  technicianId: string;
  name: string | null;
  avatarUrl?: string | null;
  etaMinutes: number;
  /** null for remote support */
  distanceKm: number | null;
  ratingAvg: number | null;
  ratingCount: number;
  priceCents: number | null;
  matchScore: number;
}

/** A "What's going on?" choice for a service, with suggested fixes to try before hiring. */
export interface ServiceIssue {
  id: string;
  name: string;
  solutions: { id: string; title: string; steps: string }[];
}

/** One row of the customer's My jobs list. */
export interface MyJob {
  id: string;
  status: JobStatus;
  title: string;
  delivery_mode: DeliveryMode;
  price_cents: number;
  currency: string;
  created_at: string;
  updated_at: string;
  technician_name: string | null;
  has_review: boolean;
}

/** What a customer sees about a technician before hiring (first name only, no contact details). */
export interface TechnicianPublicProfile {
  technicianId: string;
  name: string | null;
  avatar_url?: string | null;
  bio: string | null;
  rating_avg: number | null;
  rating_count: number;
  jobs_completed: number;
  member_since: string;
  skills: { name: string; proficiency: number }[];
  reviews: { rating: number; comment: string | null; created_at: string }[];
  etaMinutes?: number;
  distanceKm?: number | null;
  matchScore?: number;
}

export interface CurrentOffer {
  id: string;
  job_id: string;
  expires_at: string;
  eta_minutes: number | null;
  distance_m: number | null;
  title: string;
  description: string | null;
  address_text: string | null;
  delivery_mode: DeliveryMode;
  price_cents: number | null;
  currency: string;
  ai_summary?: string | null;
  /** What the technician earns from this job (their share of the pre-tax price). */
  payout_cents: number | null;
}

export interface ChatMessage {
  id: number;
  sender_id: string;
  sender_role: 'customer' | 'technician';
  body: string;
  created_at: string;
  mine: boolean;
}
export interface ChatThread {
  canSend: boolean;
  messages: ChatMessage[];
}
export type AdminJobsView = 'active' | 'attention' | 'all';
export interface AdminJobRow {
  id: string;
  title: string;
  status: JobStatus;
  delivery_mode: DeliveryMode;
  match_mode: MatchMode;
  price_cents: number | null;
  currency: string;
  payment_status: string;
  created_at: string;
  updated_at: string;
  offer_attempts: number;
  address_text: string | null;
  market: string | null;
  customer_name: string | null;
  technician_name: string | null;
  stuck: boolean;
  message_count: number;
}
interface Person { id: string; name: string | null; email: string | null; phone: string | null }
/** Dashboard numbers for the admin portal. */
export interface AdminOverview {
  technicians_online: number;
  technicians_approved: number;
  jobs_today: number;
  /** Jobs accepted in the last 7 days, and how many of those were accepted by the first technician rung. */
  accepted_week: number;
  first_ring_week: number;
  technician_share_percent: number;
}
export type AdminInvoiceRow = InvoiceRow & { customer_name: string | null; customer_email: string | null };

export interface AdminJobDetail extends Omit<AdminJobRow, 'customer_name' | 'technician_name' | 'stuck' | 'message_count'> {
  description: string | null;
  ai_summary: string | null;
  cancel_reason: string | null;
  cancelled_by_name: string | null;
  service: string | null;
  customer: Person;
  technician: Person | null;
  history: { from_status: JobStatus | null; to_status: JobStatus; created_at: string; actor: string | null; note: string | null }[];
  offers: { status: string; created_at: string; eta_minutes: number | null; technician: string | null }[];
  messages: { id: number; body: string; created_at: string; sender: string | null; sender_role: 'customer' | 'technician' }[];
  review: { rating: number; comment: string | null; created_at: string } | null;
}
export type RepeatSignal = 'email' | 'device' | 'card' | 'address' | 'name_postal' | 'gst_hst' | 'qst';
/** What two accounts share, in plain words for the admin portal. */
export const REPEAT_SIGNALS: Record<RepeatSignal, string> = {
  email: 'Same email',
  device: 'Same phone (device)',
  card: 'Same payment card',
  address: 'Same home address',
  name_postal: 'Same name and postal code',
  gst_hst: 'Same GST/HST number',
  qst: 'Same QST number',
};
export interface RepeatPerson {
  id: string;
  role: 'customer' | 'technician' | 'admin';
  full_name: string | null;
  phone: string | null;
  email: string | null;
  avatar_url: string | null;
  created_at: string;
  banned_at: string | null;
  is_blocked: boolean;
  technician_status: TechnicianStatus | null;
  review_note: string | null;
  block_note: string | null;
}
export interface RepeatMatch {
  id: number;
  kinds: RepeatSignal[];
  status: 'open' | 'same_person' | 'not_same';
  note: string | null;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
  /** The new (or other) account. */
  account: RepeatPerson;
  /** The blocked or suspended account it looks like. */
  matched_account: RepeatPerson;
}

export interface AdminCustomerRow {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  is_blocked: boolean;
  created_at: string;
  jobs: number;
  completed: number;
  cancelled: number;
  last_job_at: string | null;
}

export const DISPUTE_REASONS = {
  not_fixed: 'The problem is not fixed',
  damage: 'Something was damaged',
  overcharged: 'I was charged the wrong amount',
  no_show: 'Nobody showed up / customer was not there',
  behaviour: 'Unprofessional behaviour',
  other: 'Something else',
} as const;
export type DisputeReason = keyof typeof DISPUTE_REASONS;
export type DisputeOutcome = 'refund_full' | 'refund_partial' | 'no_refund' | 'other';
export interface Dispute {
  id: string;
  opener_role: 'customer' | 'technician';
  reason: DisputeReason;
  details: string;
  status: 'open' | 'resolved';
  outcome: DisputeOutcome | null;
  refund_cents: number | null;
  refund_status: 'none' | 'pending' | 'done' | 'failed';
  refund_error?: string | null;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
}
export interface AdminDispute extends Dispute {
  job_id: string;
  job_title: string;
  job_status: JobStatus;
  price_cents: number | null;
  currency: string;
  opened_by_name: string | null;
  resolved_by_name: string | null;
  /** An admin opened it for that person (they phoned or emailed). */
  opened_for_them: boolean;
  opened_by_admin_name: string | null;
}
export type CaseCategory = 'booking' | 'payment' | 'technician' | 'account' | 'app' | 'other';
export type CasePriority = 'normal' | 'urgent';
export interface SupportCase {
  id: string;
  number: number;
  subject: string;
  category: CaseCategory;
  priority: CasePriority;
  status: 'open' | 'closed';
  /** Typed by the admin when the person has no account. */
  contact: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  requester_id: string | null;
  requester_name: string | null;
  requester_email: string | null;
  requester_phone: string | null;
  requester_role: 'customer' | 'technician' | 'admin' | null;
  job_id: string | null;
  job_title: string | null;
  opened_by_name: string | null;
}
export interface SupportCaseDetail extends SupportCase {
  events: { id: number; kind: 'opened' | 'note' | 'closed' | 'reopened'; body: string; created_at: string; actor: string | null }[];
}
export interface SupportCaseInput {
  subject: string;
  details: string;
  category: CaseCategory;
  priority: CasePriority;
  requesterId?: string;
  contact?: string;
  jobId?: string;
}
/** not_charged: the customer's card hasn't been charged yet, so there is nothing to send. */
export type PayoutState = 'not_charged' | 'waiting' | 'failed' | 'sent' | 'refunded';
/** One technician's money in one currency. */
export interface AdminPayoutTechnician {
  technician_id: string;
  currency: string;
  name: string | null;
  avatar_url: string | null;
  payouts_ready: boolean;
  setup_started: boolean;
  waiting_cents: number;
  failed_cents: number;
  not_charged_cents: number;
  sent_cents: number;
  sent_week_cents: number;
  jobs: number;
  last_sent_at: string | null;
}
export interface AdminPayoutJob {
  job_id: string;
  technician_id: string;
  technician_name: string | null;
  currency: string;
  issued_at: string;
  title: string;
  amount_cents: number;
  state: PayoutState;
  transferred_at: string | null;
  error: string | null;
}
export interface AdminPayouts {
  /** False when the server has no Stripe key: no card is charged and no payout can go out. */
  enabled: boolean;
  technicians: AdminPayoutTechnician[];
  jobs: AdminPayoutJob[];
}
interface BookSums {
  currency: string;
  sales_cents: number;
  refunds_cents: number;
  tax_cents: number;
  total_cents: number;
  technician_cents: number;
  platform_cents: number;
  invoices: number;
}
/** The books for a period, per currency. Tax, total and both shares are after refunds. */
export interface AdminAccounting {
  totals: (BookSums & { unpaid_cents: number })[];
  months: (BookSums & { month: string })[];
  taxes: { currency: string; country: string | null; region: string | null; name: string; rate: number; taxable_cents: number; tax_cents: number }[];
}
/** One invoice, or one refund (negative amounts). */
export interface AdminLedgerLine {
  kind: 'sale' | 'refund';
  at: string;
  number: string;
  job_id: string;
  currency: string;
  billed_to: string | null;
  technician_name: string | null;
  country: string | null;
  region: string | null;
  invoice_status: string;
  tax_lines: { name: string; rate: number; amount_cents: number }[];
  factor: number;
  subtotal_cents: number;
  tax_cents: number;
  total_cents: number;
  technician_cents: number;
  platform_cents: number;
}
export interface MyProfile {
  id: string;
  role: 'customer' | 'technician' | 'admin';
  full_name: string | null;
  phone: string | null;
  email: string | null;
  locale: 'en' | 'fr';
  created_at: string;
  /** null until the customer finished sign-up (Personal or Business). */
  account_type?: 'personal' | 'business' | null;
  first_name?: string | null;
  last_name?: string | null;
}
/** Sign-up details after the phone check. */
export interface SignupInput {
  accountType: 'personal' | 'business';
  firstName: string;
  lastName: string;
  email: string;
  businessName?: string;
  address: { countryCode: string; regionCode: string; city: string; street: string; postalCode: string; lat: number; lng: number };
}
export interface SavedAddress {
  id: string;
  label: string | null;
  address_text: string;
  lat: number;
  lng: number;
}

/** What the app needs to hold the total on the customer's card with Stripe's card form (PaymentSheet). */
export type PaymentPrep =
  | { enabled: false; subtotal: number; tax: number; total: number; currency: string }
  | { enabled: true; alreadyAuthorized: true; subtotal: number; tax: number; total: number; currency: string }
  | {
      enabled: true;
      alreadyAuthorized: false;
      subtotal: number;
      tax: number;
      total: number;
      currency: string;
      publishableKey: string;
      customerId: string;
      customerSessionClientSecret: string;
      paymentIntentClientSecret: string;
      paymentIntentId: string;
    };
export type PaymentStatus = 'requires_payment' | 'authorized' | 'captured' | 'released' | 'failed' | 'refunded' | 'partially_refunded';
export interface PaymentSummary {
  enabled: boolean;
  status: PaymentStatus;
  total_cents: number | null;
  tax_cents: number | null;
  currency: string | null;
  refunded_cents: number;
  payout_cents?: number | null;
  payout_status?: 'none' | 'waiting' | 'done' | 'failed';
  payout_reversed_cents?: number;
}
export interface PayoutStatus {
  enabled: boolean;
  started: boolean;
  ready: boolean;
  requirementsDue: boolean;
  waiting_cents: number;
  waiting_jobs: number;
}
export interface AdminPaymentRow {
  job_id: string;
  title: string;
  job_status: JobStatus;
  status: PaymentStatus;
  amount_cents: number;
  tax_cents: number;
  currency: string;
  refunded_cents: number;
  transfer_status: 'none' | 'waiting' | 'done' | 'failed';
  transfer_amount_cents: number | null;
  transfer_reversed_cents: number;
  last_error: string | null;
  updated_at: string;
  customer_name: string | null;
  technician_name: string | null;
  payouts_ready: boolean | null;
}

/** Typed client for the Eze-Tech API. getToken returns the Supabase access token of the signed-in user. */
export function createApi(baseUrl: string, getToken: () => Promise<string | null>) {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await getToken();
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    // Server messages are in English; show them in the app's language when we have a translation.
    if (!res.ok) throw new ApiError(res.status, t(String(data?.message ?? res.statusText)), data);
    return data as T;
  }

  const period = (from: Date, to: Date) =>
    `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`;

  return {
    health: () => call<{ ok: boolean }>('GET', '/health'),
    /** Eze-Tech's support contacts for "Contact us" (null when not set). */
    support: () => call<{ email: string | null; phone: string | null }>('GET', '/support'),
    skills: () => call<SkillCategory[]>('GET', `/skills?lang=${i18n.get()}`),
    assist: {
      /** Is the AI helper on, and whose AI is it (named when asking permission to send the description). */
      info: () => call<{ enabled: boolean; provider: string | null }>('GET', '/assist/info'),
      triage: (input: { description: string; lat: number; lng: number; countryCode?: string; language?: 'en' | 'fr' }) =>
        call<TriageSuggestion>('POST', '/assist/triage', input),
    },
    catalog: (where: { lat: number; lng: number; countryCode?: string; regionCode?: string }) =>
      call<Catalog>('GET', `/catalog?lat=${where.lat}&lng=${where.lng}${where.countryCode ? `&country=${where.countryCode}` : ''}${where.regionCode ? `&region=${encodeURIComponent(where.regionCode)}` : ''}&lang=${i18n.get()}`),
    /** "What's going on?" choices for a service, each with suggested fixes. */
    issues: (serviceId: string) => call<ServiceIssue[]>('GET', `/services/${serviceId}/issues?lang=${i18n.get()}`),
    legal: {
      current: (audience: 'customer' | 'technician', language: 'en' | 'fr' = 'en') =>
        call<LegalDocument[]>('GET', `/legal/current?audience=${audience}&language=${language}`),
      status: () => call<{ accepted: boolean }>('GET', '/legal/status'),
      accept: (documentIds: string[]) => call<{ accepted: number }>('POST', '/legal/accept', { documentIds }),
    },
    organizations: {
      mine: () => call<Organization[]>('GET', '/organizations/mine'),
      create: (input: { legalName: string; billingEmail?: string; phone?: string; addressText?: string; gstNumber?: string; qstNumber?: string; countryCode?: string; regionCode?: string }) =>
        call<{ id: string }>('POST', '/organizations', input),
      addContact: (orgId: string, input: { email?: string; phone?: string; fullName?: string; jobTitle?: string }) =>
        call<{ added: boolean; invited: boolean }>('POST', `/organizations/${orgId}/contacts`, input),
    },
    invoices: {
      list: () => call<{ id: string; number: string; job_id: string; issued_at: string; currency: string; total_cents: number; status: string }[]>('GET', '/invoices'),
      forJob: (jobId: string) => call<InvoiceRow>('GET', `/jobs/${jobId}/invoice`),
    },
    jobs: {
      create: (input: { serviceId: string; deliveryMode: DeliveryMode; description?: string; lat: number; lng: number; countryCode?: string; regionCode?: string; organizationId?: string; addressText?: string; matchMode: MatchMode; aiSummary?: string; aiSelfHelpShown?: boolean; issueIds?: string[] }) =>
        call<Job>('POST', '/jobs', input),
      get: (id: string) => call<Job>('GET', `/jobs/${id}`),
      /** The customer's own requests, newest first. */
      mine: () => call<MyJob[]>('GET', '/jobs/mine'),
      /** A technician's public profile while choosing (only technicians on this job's list). */
      technician: (id: string, technicianId: string) => call<TechnicianPublicProfile>('GET', `/jobs/${id}/technicians/${technicianId}`),
      submit: (id: string) => call<{ job: Job; dispatch: string }>('POST', `/jobs/${id}/submit`),
      /** Hold the total on the customer's card before sending the request (card only, charged when the job is done). */
      preparePayment: (id: string) => call<PaymentPrep>('POST', `/jobs/${id}/payment`),
      checkPayment: (id: string) => call<{ status: PaymentStatus | 'off' | null }>('POST', `/jobs/${id}/payment/check`),
      payment: (id: string) => call<PaymentSummary>('GET', `/jobs/${id}/payment`),
      candidates: (id: string) => call<Candidate[]>('GET', `/jobs/${id}/candidates`),
      pick: (id: string, technicianId: string) => call<{ offerId: string; expiresAt: string }>('POST', `/jobs/${id}/pick`, { technicianId }),
      cancel: (id: string, reason?: string) => call<Job>('POST', `/jobs/${id}/cancel`, { reason }),
      setStatus: (id: string, status: JobStatus) => call<Job>('POST', `/jobs/${id}/status`, { status }),
      tracking: (id: string) => call<Tracking>('GET', `/jobs/${id}/tracking`),
      review: (id: string, rating: number, comment?: string) => call<Job>('POST', `/jobs/${id}/review`, { rating, comment }),
      disputes: (id: string) => call<Dispute[]>('GET', `/jobs/${id}/disputes`),
      reportProblem: (id: string, reason: DisputeReason, details: string) => call<Dispute>('POST', `/jobs/${id}/disputes`, { reason, details }),
      messages: (id: string, after?: number) => call<ChatThread>('GET', `/jobs/${id}/messages${after ? `?after=${after}` : ''}`),
      sendMessage: (id: string, body: string) => call<ChatMessage>('POST', `/jobs/${id}/messages`, { body }),
      /** Report the other person on the job to Eze-Tech, and optionally block them (never matched again, chat closed). */
      reportPerson: (id: string, input: { reason: ReportReason; details?: string; block?: boolean }) =>
        call<{ reported: boolean; blocked: boolean }>('POST', `/jobs/${id}/report-person`, input),
    },
    me: {
      get: () => call<MyProfile>('GET', '/me'),
      update: (input: { fullName?: string; locale?: 'en' | 'fr' }) => call<MyProfile>('PUT', '/me', input),
      signup: (input: SignupInput) => call<MyProfile>('POST', '/me/signup', input),
      addresses: () => call<SavedAddress[]>('GET', '/me/addresses'),
      addAddress: (input: { label?: string; addressText: string; lat: number; lng: number }) => call<SavedAddress>('POST', '/me/addresses', input),
      removeAddress: (id: string) => call<{ removed: boolean }>('DELETE', `/me/addresses/${id}`),
      /** Deletes the account for good. Job and invoice records are kept without the name (tax law). */
      deleteAccount: () => call<{ deleted: boolean }>('DELETE', '/me'),
      /** Phone id for repeat-account checks (stored only as a one-way hash). */
      reportDevice: (input: { deviceId: string; platform: 'android' | 'ios' }) => call<{ ok: boolean }>('POST', '/me/device', input),
    },
    devices: {
      register: (input: { token: string; platform: 'ios' | 'android' | 'web'; app: 'customer' | 'technician'; ringCapable?: boolean }) =>
        call<{ registered: boolean }>('POST', '/devices', input),
      remove: (token: string) => call<{ removed: boolean }>('DELETE', `/devices/${encodeURIComponent(token)}`),
    },
    offers: {
      accept: (id: string) => call<{ accepted: boolean; jobId: string }>('POST', `/offers/${id}/accept`),
      decline: (id: string, reason?: string) => call<{ declined: boolean }>('POST', `/offers/${id}/decline`, { reason }),
    },
    technician: {
      me: () => call<Record<string, unknown>>('GET', '/technicians/me'),
      currentOffer: () => call<CurrentOffer | null>('GET', '/technicians/me/offers/current'),
      setOnline: (online: boolean) => call<{ online: boolean }>('POST', '/technicians/me/online', { online }),
      setLocation: (lat: number, lng: number) => call<{ ok: true }>('POST', '/technicians/me/location', { lat, lng }),
      /** Empty object when there is no active job. */
      activeJob: async () => {
        const j = await call<ActiveJob | Record<string, never> | null>('GET', '/technicians/me/jobs/active');
        return j && 'id' in j ? (j as ActiveJob) : null;
      },
      history: () => call<TechnicianHistoryItem[]>('GET', '/technicians/me/jobs/history'),
      stats: () => call<TechnicianStats>('GET', '/technicians/me/stats'),
      jobs: (view: 'active' | 'done' | 'cancelled') => call<TechnicianJobRow[]>('GET', `/technicians/me/jobs?view=${view}`),
      job: (id: string) => call<TechnicianJobDetail>('GET', `/technicians/me/jobs/${id}?lang=${i18n.get()}`),
      report: (id: string, outcome: CompletionOutcome, notes?: string) => call<{ saved: boolean }>('POST', `/technicians/me/jobs/${id}/report`, { outcome, notes }),
      handBack: (id: string, reason: HandBackReason, note?: string) =>
        call<{ handedBack: boolean; countedAsCancel: boolean }>('POST', `/technicians/me/jobs/${id}/hand-back`, { reason, note }),
      rateCustomer: (id: string, rating: number, comment?: string) => call<{ rated: boolean }>('POST', `/technicians/me/jobs/${id}/rate-customer`, { rating, comment }),
      profile: () => call<TechnicianProfile>('GET', '/technicians/me/profile'),
      saveProfile: (input: TechnicianProfileInput) => call<TechnicianProfile>('PUT', '/technicians/me/profile', input),
      setAvatar: (storagePath: string) => call<TechnicianProfile>('POST', '/technicians/me/avatar', { storagePath }),
      addDocument: (input: { kind: DocumentKind; storagePath: string; fileName?: string; idType?: IdType; side?: 'front' | 'back' }) => call<{ id: string }>('POST', '/technicians/me/documents', input),
      removeDocument: (id: string) => call<{ removed: boolean; storagePath: string }>('DELETE', `/technicians/me/documents/${id}`),
      submitForReview: () => call<TechnicianProfile>('POST', '/technicians/me/submit'),
      payouts: () => call<PayoutStatus>('GET', '/payouts'),
      /** Stripe-hosted payout setup page; open it in the phone's browser, not inside the app. */
      payoutSetup: (country: 'CA' | 'US') => call<{ url: string }>('POST', '/payouts/setup', { country }),
      payoutDashboard: () => call<{ url: string }>('POST', '/payouts/dashboard'),
    },
    admin: {
      technicians: (status?: TechnicianStatus) => call<TechnicianProfile[]>('GET', `/technicians${status ? `?status=${status}` : ''}`),
      approve: (id: string) => call<{ approved: boolean }>('POST', `/technicians/${id}/approve`),
      reject: (id: string, note: string) => call<TechnicianProfile>('POST', `/technicians/${id}/reject`, { note }),
      suspend: (id: string, note: string) => call<TechnicianProfile>('POST', `/technicians/${id}/suspend`, { note }),
      jobs: (view: AdminJobsView = 'active', q?: string) =>
        call<AdminJobRow[]>('GET', `/admin/jobs?view=${view}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
      job: (id: string) => call<AdminJobDetail>('GET', `/admin/jobs/${id}`),
      cancelJob: (id: string, reason: string) => call<Job>('POST', `/jobs/${id}/cancel`, { reason }),
      disputes: (status: 'open' | 'resolved' = 'open') => call<AdminDispute[]>('GET', `/admin/disputes?status=${status}`),
      resolveDispute: (id: string, input: { outcome: DisputeOutcome; refundCents?: number; note: string }) =>
        call<Dispute>('POST', `/admin/disputes/${id}/resolve`, input),
      openDispute: (jobId: string, input: { onBehalfOf: 'customer' | 'technician'; reason: DisputeReason; details: string }) =>
        call<Dispute>('POST', `/admin/jobs/${jobId}/disputes`, input),
      cases: (status: 'open' | 'closed' = 'open', q?: string) =>
        call<SupportCase[]>('GET', `/admin/cases?status=${status}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
      casesOpen: () => call<{ open: number }>('GET', '/admin/cases/count'),
      supportCase: (id: string) => call<SupportCaseDetail>('GET', `/admin/cases/${id}`),
      openCase: (input: SupportCaseInput) => call<SupportCaseDetail>('POST', '/admin/cases', input),
      noteCase: (id: string, note: string) => call<SupportCaseDetail>('POST', `/admin/cases/${id}/notes`, { note }),
      closeCase: (id: string, note: string) => call<SupportCaseDetail>('POST', `/admin/cases/${id}/close`, { note }),
      reopenCase: (id: string, note: string) => call<SupportCaseDetail>('POST', `/admin/cases/${id}/reopen`, { note }),
      payouts: () => call<AdminPayouts>('GET', '/admin/payouts'),
      retryPayout: (jobId: string) => call<{ status: string | null }>('POST', `/admin/payouts/${jobId}/retry`),
      accounting: (from: Date, to: Date) => call<AdminAccounting>('GET', `/admin/accounting?${period(from, to)}`),
      ledger: (from: Date, to: Date) => call<AdminLedgerLine[]>('GET', `/admin/accounting/ledger?${period(from, to)}`),
      overview: (since: Date) => call<AdminOverview>('GET', `/admin/overview?since=${encodeURIComponent(since.toISOString())}`),
      invoices: () => call<AdminInvoiceRow[]>('GET', '/admin/invoices'),
      repeatAccounts: (status: 'open' | 'all' = 'open') => call<RepeatMatch[]>('GET', `/admin/repeat-accounts?status=${status}`),
      repeatAccountsOpen: () => call<{ open: number }>('GET', '/admin/repeat-accounts/count'),
      decideRepeat: (id: number, decision: 'same_person' | 'not_same', note?: string) =>
        call<{ id: number; status: string }>('POST', `/admin/repeat-accounts/${id}`, { decision, note }),
      customers: (q?: string) => call<AdminCustomerRow[]>('GET', `/admin/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
      payments: (view: 'attention' | 'all' = 'attention') => call<AdminPaymentRow[]>('GET', `/admin/payments?view=${view}`),
      retryPayments: () => call<{ released: number; captured: number; paid: number; refunded: number }>('POST', '/admin/payments/retry'),
      blockCustomer: (id: string, blocked: boolean, note?: string) =>
        call<{ id: string; is_blocked: boolean }>('POST', `/admin/customers/${id}/block`, { blocked, note }),
    },
  };
}
export type EzeApi = ReturnType<typeof createApi>;
