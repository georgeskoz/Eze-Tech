import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { t } from '@eze/client';

export interface WhereAmI {
  lat: number;
  lng: number;
  /** City name from the phone (e.g. "Ottawa", "Gatineau", "Los Angeles"), shown at the top of the app. */
  city: string | null;
  region: string | null;
  countryCode: string | undefined;
  /** Province/state code (e.g. QC, ON) for sales tax. */
  regionCode: string | undefined;
  /** Best guess at the street address, to prefill the address field (the customer adds apartment/buzzer). */
  street: string | null;
}

/**
 * Current location and city. A customer is always served where they are right now, so someone from Ottawa visiting
 * Los Angeles sees "Los Angeles", local technicians and local prices.
 */
export function useWhereAmI() {
  const [where, setWhere] = useState<WhereAmI | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) throw new Error(t('Turn on location so we can find technicians and prices where you are.'));
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const [place] = await Location.reverseGeocodeAsync(pos.coords).catch(() => []);
      setWhere({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        city: place?.city ?? place?.subregion ?? null,
        region: place?.region ?? null,
        countryCode: place?.isoCountryCode ?? undefined,
        regionCode: toRegionCode(place?.region),
        street: place ? [[place.streetNumber, place.street].filter(Boolean).join(' '), place.city].filter(Boolean).join(', ') || null : null,
      });
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { where, error, refresh };
}

// Province names as phones report them (English and French) -> codes used for sales tax.
const CA_PROVINCES: Record<string, string> = {
  alberta: 'AB', 'british columbia': 'BC', 'colombie-britannique': 'BC', manitoba: 'MB', 'new brunswick': 'NB',
  'nouveau-brunswick': 'NB', 'newfoundland and labrador': 'NL', 'terre-neuve-et-labrador': 'NL', 'nova scotia': 'NS',
  'nouvelle-écosse': 'NS', 'northwest territories': 'NT', 'territoires du nord-ouest': 'NT', nunavut: 'NU', ontario: 'ON',
  'prince edward island': 'PE', 'île-du-prince-édouard': 'PE', quebec: 'QC', québec: 'QC', saskatchewan: 'SK', yukon: 'YT',
};

/** "Quebec" / "Québec" / "QC" -> "QC". US states usually come back as 2-letter codes already. */
export function toRegionCode(region: string | null | undefined): string | undefined {
  if (!region) return undefined;
  const r = region.trim();
  if (/^[A-Za-z]{2}$/.test(r)) return r.toUpperCase();
  return CA_PROVINCES[r.toLowerCase()];
}
