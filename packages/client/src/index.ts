import type { DeliveryMode, JobStatus, MatchMode } from '@eze/shared';
import type { InvoiceRow } from './invoice.js';
export * from './invoice.js';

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
  cents == null ? '' : new Intl.NumberFormat('en-CA', { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);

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
  created_at: string;
}

export interface Candidate {
  technicianId: string;
  name: string | null;
  etaMinutes: number;
  /** null for remote support */
  distanceKm: number | null;
  ratingAvg: number | null;
  ratingCount: number;
  priceCents: number | null;
  matchScore: number;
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
  /** What the technician earns from this job (their share of the pre-tax price). */
  payout_cents: number | null;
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
    if (!res.ok) throw new ApiError(res.status, data?.message ?? res.statusText, data);
    return data as T;
  }

  return {
    health: () => call<{ ok: boolean }>('GET', '/health'),
    catalog: (where: { lat: number; lng: number; countryCode?: string; regionCode?: string }) =>
      call<Catalog>('GET', `/catalog?lat=${where.lat}&lng=${where.lng}${where.countryCode ? `&country=${where.countryCode}` : ''}${where.regionCode ? `&region=${encodeURIComponent(where.regionCode)}` : ''}`),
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
      create: (input: { serviceId: string; deliveryMode: DeliveryMode; description?: string; lat: number; lng: number; countryCode?: string; regionCode?: string; organizationId?: string; addressText?: string; matchMode: MatchMode }) =>
        call<Job>('POST', '/jobs', input),
      get: (id: string) => call<Job>('GET', `/jobs/${id}`),
      submit: (id: string) => call<{ job: Job; dispatch: string }>('POST', `/jobs/${id}/submit`),
      candidates: (id: string) => call<Candidate[]>('GET', `/jobs/${id}/candidates`),
      pick: (id: string, technicianId: string) => call<{ offerId: string; expiresAt: string }>('POST', `/jobs/${id}/pick`, { technicianId }),
      cancel: (id: string, reason?: string) => call<Job>('POST', `/jobs/${id}/cancel`, { reason }),
      setStatus: (id: string, status: JobStatus) => call<Job>('POST', `/jobs/${id}/status`, { status }),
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
    },
  };
}
export type EzeApi = ReturnType<typeof createApi>;
