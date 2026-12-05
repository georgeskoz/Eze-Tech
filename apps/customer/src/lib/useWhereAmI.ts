import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';

export interface WhereAmI {
  lat: number;
  lng: number;
  /** City name from the phone (e.g. "Ottawa", "Gatineau", "Los Angeles"), shown at the top of the app. */
  city: string | null;
  region: string | null;
  countryCode: string | undefined;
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
      if (!perm.granted) throw new Error('Turn on location so we can find technicians and prices where you are.');
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const [place] = await Location.reverseGeocodeAsync(pos.coords).catch(() => []);
      setWhere({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        city: place?.city ?? place?.subregion ?? null,
        region: place?.region ?? null,
        countryCode: place?.isoCountryCode ?? undefined,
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
