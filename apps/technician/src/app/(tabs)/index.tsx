import type { ActiveJob, CurrentOffer, TechnicianStats } from '@eze/client';
import { formatPrice, t } from '@eze/client';
import * as Location from 'expo-location';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, Switch, Text, View } from 'react-native';
import { ActiveJobCard } from '@/lib/ActiveJobCard';
import { ActivePackageCard, PackageOffer } from '@/lib/PackageCards';
import { registerForPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { useCountdown } from '@/lib/useCountdown';
import { useTermsGate } from '@/lib/useTermsGate';
import { Avatar, Body, Button, Card, Icon, Page, Stars, Subtitle, UI } from '@/lib/ui';

/** One number on the home screen (old "Completed work" / "Jobs in progress" boxes). */
function Stat({ icon, value, label, onPress }: { icon: Parameters<typeof Icon>[0]['name']; value: string; label: string; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={!onPress} style={{ flex: 1, minWidth: '45%', backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1, borderColor: UI.line, padding: 14, gap: 6 }}>
      <Icon name={icon} color={UI.greenDark} />
      <Text style={{ fontSize: 22, fontWeight: '800', color: UI.ink }}>{value}</Text>
      <Text style={{ color: UI.muted }}>{label}</Text>
    </Pressable>
  );
}

/**
 * Technician home (old "Home"): photo, name and stars, the online switch, a ringing job to answer within 30 seconds
 * (push + in-app countdown), the job in progress, and numbers: jobs done, in progress, earned this week, waiting payout.
 */
export default function Home() {
  useTermsGate();
  const [online, setOnline] = useState(false);
  const [offer, setOffer] = useState<CurrentOffer | null>(null);
  const [job, setJob] = useState<ActiveJob | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [stats, setStats] = useState<TechnicianStats | null>(null);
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
      api.technician.stats().then(setStats).catch(() => {});
      loadJob().catch(() => {});
    }, [loadJob]),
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

  // Compare with the clock: on the first render of a new ring the countdown still reads 0.
  useEffect(() => {
    if (offer && secondsLeft === 0 && new Date(offer.expires_at).getTime() <= Date.now()) setOffer(null);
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

  const cur = stats?.currency ?? 'cad';
  return (
    <Page tab>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Avatar name={stats?.full_name} size={60} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 22, fontWeight: '800', color: UI.ink }}>{stats?.full_name ?? 'Eze Tech Pro'}</Text>
          {stats && <Stars avg={stats.rating_avg} count={stats.rating_count} />}
        </View>
      </View>

      <Card tone={online ? 'green' : undefined} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Icon name={online ? 'radio' : 'moon-outline'} size={26} color={online ? UI.greenDark : UI.muted} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: UI.ink }}>{online ? t('You are online') : t('You are offline')}</Text>
          <Body muted>{online ? t('Nearby requests will ring here.') : t('Go online to start receiving requests.')}</Body>
        </View>
        <Switch value={online} onValueChange={toggleOnline} disabled={busy} trackColor={{ true: UI.green }} />
      </Card>

      {status && status !== 'approved' && (
        <Card tone="yellow">
          <Text style={{ fontWeight: '700', color: UI.ink }}>
            {status === 'rejected' ? t('Your profile needs changes') : status === 'suspended' ? t('Your account is suspended') : t('Finish your profile to start getting jobs')}
          </Text>
          <Button label={t('Open my profile')} variant="secondary" onPress={() => router.push('/profile')} />
        </Card>
      )}

      {offer && (
        <View style={{ backgroundColor: UI.yellow, borderRadius: 18, padding: 18, gap: 10 }}>
          <Text style={{ fontSize: 44, fontWeight: '800', textAlign: 'center' }}>{secondsLeft}s</Text>
          {offer.package ? <PackageOffer offer={offer} /> : (
            <>
              <Text style={{ fontSize: 20, fontWeight: '700' }}>{offer.title}</Text>
              {offer.description ? <Body>{offer.description}</Body> : null}
              {offer.ai_summary ? <Body muted>{t('AI summary: {text}', { text: offer.ai_summary })}</Body> : null}
              <Body>
                {offer.delivery_mode === 'remote'
                  ? t('Remote support')
                  : `${t('{n} min away', { n: offer.eta_minutes ?? '?' })}${offer.distance_m != null ? ` · ${(offer.distance_m / 1000).toFixed(1)} km` : ''}`}
              </Body>
            </>
          )}
          <Text style={{ fontSize: 22, fontWeight: '800' }}>{t('You earn {amount}', { amount: formatPrice(offer.payout_cents, offer.currency) })}</Text>
          <Body>{t('Paid to you through the app. Customers pay by card only; never accept cash.')}</Body>
          <Button label={t('Accept')} onPress={() => respond(true)} busy={busy} variant="green" icon="checkmark" />
          <Button label={t('Decline')} onPress={() => respond(false)} busy={busy} variant="secondary" />
        </View>
      )}

      {job && (
        <>
          <Subtitle>{t('Job in progress')}</Subtitle>
          {job.kind === 'package' ? <ActivePackageCard job={job} /> : <ActiveJobCard job={job} onChange={() => void loadJob()} />}
        </>
      )}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat icon="checkmark-done-outline" value={String(stats?.completed ?? 0)} label={t('Jobs done')} onPress={() => router.push('/jobs')} />
        <Stat icon="construct-outline" value={String(stats?.active ?? 0)} label={t('In progress')} onPress={() => router.push('/jobs')} />
        <Stat icon="trending-up-outline" value={formatPrice(stats?.week_cents ?? 0, cur)} label={t('Earned in the last 7 days')} onPress={() => router.push('/earnings')} />
        <Stat icon="hourglass-outline" value={formatPrice(stats?.waiting_cents ?? 0, cur)} label={t('Waiting for payout')} onPress={() => router.push('/earnings')} />
      </View>
      {stats?.bio ? <Body muted>{stats.bio}</Body> : null}
    </Page>
  );
}
