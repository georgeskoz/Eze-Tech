import type { CurrentOffer } from '@eze/client';
import { BRAND, formatPrice } from '@eze/client';
import * as Location from 'expo-location';
import { Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';
import { api, supabase } from '@/lib/supabase';
import { useCountdown } from '@/lib/useCountdown';
import { useTermsGate } from '@/lib/useTermsGate';
import { Body, Button, Screen, Title } from '@/lib/ui';

/**
 * Phase 1 technician home: go online, share location, see a ringing job with a 30-second countdown.
 * TODO(phase 2): background location task, full-screen ring (Android) / time-sensitive push + Live Activity (iOS),
 * job flow screens, onboarding and document upload.
 */
export default function Home() {
  useTermsGate();
  const [online, setOnline] = useState(false);
  const [offer, setOffer] = useState<CurrentOffer | null>(null);
  const [busy, setBusy] = useState(false);
  const watcher = useRef<Location.LocationSubscription | null>(null);
  const secondsLeft = useCountdown(offer?.expires_at);

  const loadOffer = useCallback(async () => setOffer(await api.technician.currentOffer()), []);

  useEffect(() => {
    let userId: string | undefined;
    let ch: ReturnType<typeof supabase.channel> | undefined;
    supabase.auth.getUser().then(({ data }) => {
      userId = data.user?.id;
      if (!userId) return;
      ch = supabase
        .channel(`offers-${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'job_offers', filter: `technician_id=eq.${userId}` }, () => void loadOffer())
        .subscribe();
    });
    loadOffer().catch(() => {});
    return () => {
      if (ch) void supabase.removeChannel(ch);
    };
  }, [loadOffer]);

  useEffect(() => {
    if (offer && secondsLeft === 0) setOffer(null);
  }, [offer, secondsLeft]);

  async function toggleOnline(next: boolean) {
    setBusy(true);
    try {
      if (next) {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!perm.granted) throw new Error('Location is needed to receive nearby jobs.');
        const pos = await Location.getCurrentPositionAsync({});
        await api.technician.setLocation(pos.coords.latitude, pos.coords.longitude);
        watcher.current = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: 30_000, distanceInterval: 100 }, (p) =>
          void api.technician.setLocation(p.coords.latitude, p.coords.longitude),
        );
      } else {
        watcher.current?.remove();
        watcher.current = null;
      }
      await api.technician.setOnline(next);
      setOnline(next);
    } catch (e) {
      Alert.alert('Could not change status', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function respond(accept: boolean) {
    if (!offer) return;
    setBusy(true);
    try {
      if (accept) {
        await api.offers.accept(offer.id);
        Alert.alert('Job accepted', 'Head to the customer when you are ready.');
      } else {
        await api.offers.decline(offer.id);
      }
    } catch (e) {
      Alert.alert('Too late', (e as Error).message);
    } finally {
      setOffer(null);
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Eze Tech Pro' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Title>{online ? 'You are online' : 'You are offline'}</Title>
        <Switch value={online} onValueChange={toggleOnline} disabled={busy} trackColor={{ true: BRAND.green }} />
      </View>
      <Body muted>{online ? 'Nearby requests will ring here.' : 'Go online to start receiving requests.'}</Body>

      {offer && (
        <View style={{ backgroundColor: BRAND.yellow, borderRadius: 18, padding: 18, gap: 10 }}>
          <Text style={{ fontSize: 44, fontWeight: '800', textAlign: 'center' }}>{secondsLeft}s</Text>
          <Text style={{ fontSize: 20, fontWeight: '700' }}>{offer.title}</Text>
          {offer.description ? <Body>{offer.description}</Body> : null}
          <Body>
            {offer.delivery_mode === 'remote'
              ? 'Remote support'
              : `${offer.eta_minutes ?? '?'} min away${offer.distance_m != null ? ` · ${(offer.distance_m / 1000).toFixed(1)} km` : ''}`}
          </Body>
          <Text style={{ fontSize: 22, fontWeight: '800' }}>You earn {formatPrice(offer.payout_cents, offer.currency)}</Text>
          <Body>Paid to you through the app. Customers pay by card only; never accept cash.</Body>
          <Button label="Accept" onPress={() => respond(true)} busy={busy} variant="secondary" />
          <Button label="Decline" onPress={() => respond(false)} busy={busy} variant="danger" />
        </View>
      )}

      <Button label="Sign out" variant="secondary" onPress={() => supabase.auth.signOut()} />
    </Screen>
  );
}
