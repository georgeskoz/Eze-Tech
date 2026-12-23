import * as Location from 'expo-location';
import { toRegionCode } from '@/lib/useWhereAmI';

export interface Spot {
  lat: number;
  lng: number;
  countryCode?: string;
  regionCode?: string;
}
export interface FoundPlace extends Spot {
  /** Street address to show and edit; empty when the phone doesn't know one. */
  address: string;
}

/** The street address at a point on the map, from the phone's own address lookup. */
export async function placeAt(lat: number, lng: number): Promise<FoundPlace> {
  const [p] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng }).catch(() => []);
  const street = p ? [p.streetNumber, p.street].filter(Boolean).join(' ') || p.name : null;
  return {
    lat, lng, countryCode: p?.isoCountryCode ?? undefined, regionCode: toRegionCode(p?.region),
    address: p ? [street, p.city ?? p.subregion, [toRegionCode(p.region) ?? p.region, p.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '',
  };
}

/** Finds a typed address. Null when the phone can't find it. */
export async function findAddress(text: string): Promise<FoundPlace | null> {
  const [hit] = await Location.geocodeAsync(text).catch(() => []);
  if (!hit) return null;
  const p = await placeAt(hit.latitude, hit.longitude);
  return { ...p, address: p.address || text.trim() };
}
