import type { Catalog, Category, Service, ServiceIssue } from '@eze/client';
import type { DeliveryMode } from '@eze/shared';
import { useSyncExternalStore } from 'react';
import type { WhereAmI } from '@/lib/useWhereAmI';

/**
 * The request the customer is building, one step per screen (like the 2019 app):
 * category → service → what's going on → suggested fixes → where and when → review and pay → choose a technician.
 */
export interface Booking {
  where: WhereAmI | null;
  catalog: Catalog | null;
  category: Category | null;
  service: Service | null;
  issues: ServiceIssue[];
  issueIds: string[];
  /** "Something else" text the customer typed on the issues step. */
  otherIssue: string;
  /** From the AI helper, when the customer used it. */
  aiSummary?: string;
  aiShown: boolean;
  mode: DeliveryMode;
  /** null = the address typed below (prefilled with where the phone is); otherwise a saved address id. */
  placeId: string | null;
  addressText: string;
  notes: string;
  forOrg: string | null;
  autoMatch: boolean;
}

const empty = (): Booking => ({
  where: null, catalog: null, category: null, service: null, issues: [], issueIds: [], otherIssue: '', aiShown: false,
  mode: 'onsite', placeId: null, addressText: '', notes: '', forOrg: null, autoMatch: false,
});

let state: Booking = empty();
const listeners = new Set<() => void>();

export const booking = {
  get: () => state,
  set(patch: Partial<Booking>) {
    state = { ...state, ...patch };
    for (const l of listeners) l();
  },
  /** Start a new request for a service (keeps where the customer is and the catalog). */
  start(service: Service, category: Category | null, extra: Partial<Booking> = {}) {
    booking.set({
      ...empty(), where: state.where, catalog: state.catalog, category, service,
      mode: service.deliveryModes.includes('onsite') ? 'onsite' : 'remote', ...extra,
    });
  },
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
};

export function useBooking(): Booking {
  return useSyncExternalStore(booking.subscribe, booking.get, booking.get);
}

/** Sales taxes on a flat price (rates are percentages, e.g. GST 5 + QST 9.975). Final amounts are on the invoice. */
export function taxLines(priceCents: number, taxes: Catalog['taxes'] | undefined) {
  const lines = (taxes ?? []).map((x) => ({ name: x.name, rate: Number(x.rate), cents: Math.round((priceCents * Number(x.rate)) / 100) })).filter((x) => x.rate > 0);
  return { lines, total: priceCents + lines.reduce((s, x) => s + x.cents, 0) };
}

/** "Computers › Windows install", under the title of each step. */
export const trail = (b: Booking) => [b.category?.name, b.service?.name].filter(Boolean).join(' › ');

/** Text the technician reads: what the customer ticked, what they typed. */
export function describe(b: Booking): string | undefined {
  const picked = b.issues.filter((i) => b.issueIds.includes(i.id)).map((i) => i.name);
  if (b.otherIssue.trim()) picked.push(b.otherIssue.trim());
  const parts = [picked.length ? picked.join(', ') : '', b.notes.trim()].filter(Boolean);
  return parts.length ? parts.join('\n') : undefined;
}
