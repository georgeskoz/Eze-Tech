import type { NewPackage, PackageOption, PackageQuote } from '@eze/client';
import type { DropoffMethod, PackageCategory, PackageDirection, PackagePlace, PackageSize, PackageSpeed, PickupMethod } from '@eze/shared';
import { useSyncExternalStore } from 'react';

/** One end of the trip while the customer fills it in. */
export interface PlaceDraft {
  spot: { lat: number; lng: number; countryCode?: string; regionCode?: string } | null;
  address: string;
  place: PackagePlace;
  unit: string;
  name: string;
  phone: string;
  instructions: string;
  /** The contact and door details were saved, so this end is finished. */
  ready: boolean;
}

/** The package being ordered: addresses, then the package, then the speed, then review and pay. */
export interface PackageDraft {
  direction: PackageDirection;
  pickup: PlaceDraft & { method: PickupMethod };
  dropoff: PlaceDraft & { method: DropoffMethod };
  size: PackageSize | null;
  weightKg: number;
  category: PackageCategory | null;
  contents: string;
  valueText: string;
  /** Uploaded photo (path) and the copy on the phone to show. */
  photo: { path: string; uri: string } | null;
  sealed: boolean;
  quote: PackageQuote | null;
  speed: PackageSpeed;
  tipCents: number;
  usePin: boolean;
  forOrg: string | null;
  agreed: boolean;
}

const place = (): PlaceDraft => ({ spot: null, address: '', place: 'house', unit: '', name: '', phone: '', instructions: '', ready: false });
const empty = (): PackageDraft => ({
  direction: 'sending', pickup: { ...place(), method: 'curb' }, dropoff: { ...place(), method: 'curb' }, size: null, weightKg: 1, category: null,
  contents: '', valueText: '', photo: null, sealed: false, quote: null, speed: 'express', tipCents: 0, usePin: true, forOrg: null, agreed: false,
});

let state = empty();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export type Side = 'pickup' | 'dropoff';
export const draft = {
  get: () => state,
  set(patch: Partial<PackageDraft>) {
    state = { ...state, ...patch };
    emit();
  },
  setSide(side: Side, patch: Partial<PackageDraft['pickup'] | PackageDraft['dropoff']>) {
    state = { ...state, [side]: { ...state[side], ...patch }, quote: null };
    emit();
  },
  /** "I'm sending" / "I'm receiving": the customer's own end swaps, with what they typed for each person. */
  turn(direction: PackageDirection) {
    if (direction === state.direction) return;
    const { method: pickupMethod, ...a } = state.pickup;
    const { method: dropoffMethod, ...b } = state.dropoff;
    state = {
      ...state, direction, quote: null,
      pickup: { ...b, method: dropoffMethod === 'leave' ? 'door' : dropoffMethod },
      dropoff: { ...a, method: pickupMethod },
    };
    emit();
  },
  reset() {
    state = empty();
    emit();
  },
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
};
export function useDraft() {
  return useSyncExternalStore(draft.subscribe, draft.get, draft.get);
}

/** "45" or "45,50" -> cents; null when it isn't an amount. */
export function toCents(text: string): number | null {
  const n = Number(text.trim().replace(/\s/g, '').replace('$', '').replace(',', '.'));
  return text.trim() && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

export const chosenOption = (d: PackageDraft): PackageOption | null => d.quote?.options.find((o) => o.speed === d.speed) ?? null;
/** What the customer pays, and what is held on the card until the delivery is over. */
export function totals(d: PackageDraft) {
  const o = chosenOption(d);
  if (!o) return null;
  const total = o.totalCents + d.tipCents;
  return { total, held: Math.max(total, o.returnTotalCents) };
}

/** The order as the server wants it, or null while something is missing. */
export function toOrder(d: PackageDraft, termsVersion: string): NewPackage | null {
  const t = totals(d);
  const value = toCents(d.valueText);
  if (!t || !d.pickup.spot || !d.dropoff.spot || !d.size || !d.category || value == null || !d.sealed || !d.agreed) return null;
  const end = <M,>(p: PlaceDraft & { method: M }) => ({
    ...p.spot!, address: p.address.trim(), unit: p.unit.trim() || undefined, place: p.place, name: p.name.trim(), phone: p.phone.trim(),
    instructions: p.instructions.trim() || undefined, method: p.method,
  });
  return {
    direction: d.direction, pickup: end(d.pickup), dropoff: end(d.dropoff), pinRequired: d.usePin && d.dropoff.method !== 'leave',
    size: d.size, weightKg: d.weightKg, category: d.category, contents: d.contents.trim(), declaredValueCents: value, photoPath: d.photo?.path,
    speed: d.speed, tipCents: d.tipCents, expectedTotalCents: t.total, sealedConfirmed: true, termsVersion, organizationId: d.forOrg ?? undefined,
  };
}
