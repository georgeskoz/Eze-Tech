import type { ActiveJob, CurrentOffer } from '@eze/client';
import { BRAND, formatPrice, t } from '@eze/client';
import * as Location from 'expo-location';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';
import { ActiveJobCard } from '@/lib/ActiveJobCard';
import { registerForPush, unregisterPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { useCountdown } from '@/lib/useCountdown';
import { useTermsGate } from '@/lib/useTermsGate';
import { Body, Button, Screen, Title } from '@/lib/ui';

/**
 * Technician home: go online, share location, answer a ringing job within 30 seconds (push + in-app countdown), then
 * work the job step by step. TODO: background location task, Android full-screen ring (needs the user's permission),
 * iOS Live Activity countdown, onboarding and document upload.
 */
export default function Home() {
  useTermsGate();
  const [online, setOnline] = useState(false);
  const [offer, setOffer] = useState<CurrentOffer | null>(null);
  const [job, setJob] = useState<ActiveJob | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const watcher = useRef<Location.LocationSubscription | null>(null);
  const secondsLeft = useCountdown(offer?.expires_at);

  const loadOffer = useCallback(async () => {
    const o = await api.technician.currentOffer();
    setOffer(o && 'id' in o ? o : null);
  }, []);
  const loadJob = useCallback(async () => setJob(await api.technician.activeJob()), []);

  // Re-check approval whenever this screen comes back into view (e.g. after editing the profile).
  useFocusEffect(
    useCallback(() => {
      api.technician.profile().then((p) => setStatus(p.status)).catch(() => {});
    }, []),
  );

  useEffect(() => {
    registerForPush().catch(() => {});
    loadJob().catch(() => {});
  }, [loadJob]);

  useEffect(() => {
    let userId: string | undefined;
    let ch: ReturnType<typeof supabase.channel> | undefined;
    supabase.auth.getUser().then(({ data }) => {
      userId = data.user?.id;
      if (!userId) return;
      ch = supabase
        .channel(`offers-${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'job_offers', filter: `technician_id=eq.${userId}` }, () => void loadOffer())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'jobs', filter: `assigned_technician_id=eq.${userId}` }, () => void loadJob())
        .subscribe();
    });
    loadOffer().catch(() => {});
    return () => {
      if (ch) void supabase.removeChannel(ch);
    };
  }, [loadOffer, loadJob]);

  useEffect(() => {
    if (offer && secondsLeft === 0) setOffer(null);
  }, [offer, secondsLeft]);

  async function startSharingLocation() {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) throw new Error(t('Location is needed to receive nearby jobs.'));
    const pos = await Location.getCurrentPositionAsync({});
    await api.technician.setLocation(pos.coords.latitude, pos.coords.longitude);
    watcher.current?.remove();
    watcher.current = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: 15_000, distanceInterval: 50 }, (p) =>
      void api.technician.setLocation(p.coords.latitude, p.coords.longitude),
    );
  }

  // Start in the state the server has (e.g. after reopening the app), and stop watching location when leaving.
  useEffect(() => {
    api.technician
      .me()
      .then(async (me) => {
        if (!me.is_online) return;
        setOnline(true);
        await startSharingLocation();
      })
      .catch(() => {});
    return () => {
      watcher.current?.remove();
      watcher.current = null;
    };
  }, []);

  async function toggleOnline(next: boolean) {
    setBusy(true);
    try {
      if (next) {
        await startSharingLocation();
      } else {
        watcher.current?.remove();
        watcher.current = null;
      }
      await api.technician.setOnline(next);
      setOnline(next);
    } catch (e) {
      Alert.alert(t('Could not change status'), (e as Error).message);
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
        await loadJob();
      } else {
        await api.offers.decline(offer.id);
      }
    } catch (e) {
      Alert.alert(t('Too late'), (e as Error).message);
    } finally {
      setOffer(null);
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Eze Tech Pro' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Title>{online ? t('You are online') : t('You are offline')}</Title>
        <Switch value={online} onValueChange={toggleOnline} disabled={busy} trackColor={{ true: BRAND.green }} />
      </View>
      <Body muted>{online ? t('Nearby requests will ring here.') : t('Go online to start receiving requests.')}</Body>

      {status && status !== 'approved' && (
        <View style={{ backgroundColor: BRAND.yellow, borderRadius: 14, padding: 14, gap: 8 }}>
          <Text style={{ fontWeight: '700' }}>
            {status === 'rejected' ? t('Your profile needs changes') : status === 'suspended' ? t('Your account is suspended') : t('Finish your profile to start getting jobs')}
          </Text>
          <Button label={t('Open my profile')} variant="secondary" onPress={() => router.push('/profile')} />
        </View>
      )}

      {job && <ActiveJobCard job={job} onChange={() => void loadJob()} />}

      {offer && (
        <View style={{ backgroundColor: BRAND.yellow, borderRadius: 18, padding: 18, gap: 10 }}>
          <Text style={{ fontSize: 44, fontWeight: '800', textAlign: 'center' }}>{secondsLeft}s</Text>
          <Text style={{ fontSize: 20, fontWeight: '700' }}>{offer.title}</Text>
          {offer.description ? <Body>{offer.description}</Body> : null}
          {offer.ai_summary ? <Body muted>{t('AI summary: {text}', { text: offer.ai_summary })}</Body> : null}
          <Body>
            {offer.delivery_mode === 'remote'
              ? t('Remote support')
              : `${t('{n} min away', { n: offer.eta_minutes ?? '?' })}${offer.distance_m != null ? ` · ${(offer.distance_m / 1000).toFixed(1)} km` : ''}`}
          </Body>
          <Text style={{ fontSize: 22, fontWeight: '800' }}>{t('You earn {amount}', { amount: formatPrice(offer.payout_cents, offer.currency) })}</Text>
          <Body>{t('Paid to you through the app. Customers pay by card only; never accept cash.')}</Body>
          <Button label={t('Accept')} onPress={() => respond(true)} busy={busy} variant="secondary" />
          <Button label={t('Decline')} onPress={() => respond(false)} busy={busy} variant="danger" />
        </View>
      )}

      <Button label={t('My profile')} variant="secondary" onPress={() => router.push('/profile')} />
      <Button label={t('My jobs and earnings')} variant="secondary" onPress={() => router.push('/history')} />
      <Button label={t('Sign out')} variant="secondary" onPress={() => void unregisterPush().then(() => supabase.auth.signOut())} />
    </Screen>
  );
}
