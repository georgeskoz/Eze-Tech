import type { JobStatus, MatchMode } from '@eze/shared';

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

export interface Job {
  id: string;
  status: JobStatus;
  match_mode: MatchMode;
  title: string;
  description: string | null;
  assigned_technician_id: string | null;
  lat: number;
  lng: number;
  created_at: string;
}

export interface Candidate {
  technicianId: string;
  name: string | null;
  etaMinutes: number;
  distanceKm: number;
  ratingAvg: number | null;
  ratingCount: number;
  hourlyRateCents: number;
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
    jobs: {
      create: (input: { title: string; description?: string; lat: number; lng: number; addressText?: string; matchMode: MatchMode; requiredSkillIds?: string[]; categoryId?: string }) =>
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
