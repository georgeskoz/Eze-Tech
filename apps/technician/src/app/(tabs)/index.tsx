import type { ActiveJob, CurrentOffer, DocumentKind, TechnicianProfile, TechnicianStats } from '@eze/client';
import { formatPrice, t } from '@eze/client';
import * as Location from 'expo-location';
import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActiveJobCard } from '@/lib/ActiveJobCard';
import { registerForPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { useCountdown } from '@/lib/useCountdown';
import { useTermsGate } from '@/lib/useTermsGate';
import { Avatar, Badge, Body, Button, Card, Icon, Page, SectionLabel, Stat, Steps, UI } from '@/lib/ui';

/** One number on the home screen ("Completed work", "Jobs in progress"). */
function Number({ value, label, onPress }: { value: string; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ flexGrow: 1, width: '45%', backgroundColor: UI.surface, borderRadius: 20, borderWidth: 1, borderColor: UI.line, padding: 16, gap: 4, opacity: pressed ? 0.85 : 1 })}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: UI.muted }}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 24, fontWeight: '800', color: UI.forest }}>{value}</Text>
    </Pressable>
  );
}

/** What is still needed before the first job, with a mark for each part. */
function FinishProfile({ profile, payoutsReady }: { profile: TechnicianProfile; payoutsReady: boolean }) {
  const router = useRouter();
  const doc = (kind: DocumentKind) => {
    const files = profile.documents.filter((d) => d.kind === kind);
    if (files.some((d) => d.status === 'accepted')) return { state: 'done' as const, text: t('Accepted') };
    if (files.some((d) => d.status === 'submitted')) return { state: 'wait' as const, text: t('Waiting for review') };
    return { state: 'todo' as const, text: files.length ? t('Please add it again') : t('Required before approval') };
  };
  const about = !!profile.avatar_url && !!profile.full_name && profile.skills.length > 0;
  const parts = [
    { title: t('About you and skills'), state: about ? ('done' as const) : ('todo' as const), text: profile.skills.slice(0, 2).map((x) => x.name).join(', ') || t('Photo, name and skills') },
    { title: t('Government ID'), ...doc('government_id') },
    { title: t('Police background check'), ...doc('police_check') },
    { title: t('Payout account'), state: payoutsReady ? ('done' as const) : ('todo' as const), text: payoutsReady ? t('Ready') : t('So you can get paid') },
  ];
  const done = parts.filter((p) => p.state === 'done').length;
  const notSent = !profile.submitted_at;
  return (
    <Card style={{ borderRadius: 20, gap: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <Text style={{ flex: 1, fontSize: 18, fontWeight: '800', color: UI.ink }}>
          {profile.status === 'rejected' ? t('Your profile needs changes') : profile.status === 'suspended' ? t('Your account is suspended') : notSent ? t('Finish your profile') : t('We are reviewing your profile')}
        </Text>
        <Text style={{ fontWeight: '700', color: UI.forest }}>{t('{n} of {total}', { n: done, total: parts.length })}</Text>
      </View>
      <Steps current={done - 1} total={parts.length} />
      {profile.review_note ? <Body>{t('Note from Eze Tech: {note}', { note: profile.review_note })}</Body> : null}
      {parts.map((p) => (
        <View key={p.title} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View
            style={{
              width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: p.state === 'todo' ? 2 : 0, borderStyle: 'dashed', borderColor: '#B4C2B8',
              backgroundColor: p.state === 'done' ? UI.green : p.state === 'wait' ? UI.yellowSoft : 'transparent',
            }}
          >
            {p.state === 'todo' ? null : <Icon name={p.state === 'done' ? 'checkmark' : 'time-outline'} size={18} color={p.state === 'done' ? '#fff' : UI.ink} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{p.title}</Text>
            <Text style={{ color: UI.muted }}>{p.text}</Text>
          </View>
        </View>
      ))}
      <Button label={notSent ? t('Continue sign-up') : t('Open my profile')} onPress={() => router.push(notSent ? '/onboarding' : '/profile')} />
      {!payoutsReady && <Button label={t('Set up payouts')} variant="secondary" onPress={() => router.push('/payouts')} />}
    </Card>
  );
}

/**
 * Technician home: dark header with your name and the online switch, a ringing job to answer within 30 seconds
 * (push + in-app countdown), the job in progress, and numbers: jobs done, in progress, earned this week, waiting payout.
 */
export default function Home() {
  useTermsGate();
  const [online, setOnline] = useState(false);
  const [offer, setOffer] = useState<CurrentOffer | null>(null);
  const [job, setJob] = useState<ActiveJob | null>(null);
  const [profile, setProfile] = useState<TechnicianProfile | null>(null);
  const [payoutsReady, setPayoutsReady] = useState(true); // until we know better, don't ask for it
  const [stats, setStats] = useState<TechnicianStats | null>(null);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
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
      api.technician.profile().then(setProfile).catch(() => {});
      api.technician.payouts().then((p) => setPayoutsReady(p.ready || !p.enabled)).catch(() => {});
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
  const first = profile?.first_name || (profile?.full_name ?? stats?.full_name)?.split(/\s+/)[0];
  const approved = !profile || profile.status === 'approved';
  return (
    <Page
      tab
      bleed
      top={
        <View style={{ backgroundColor: UI.night, borderBottomLeftRadius: 36, borderBottomRightRadius: 36, paddingTop: insets.top + 16, paddingHorizontal: 22, paddingBottom: 22, marginBottom: 12, gap: 18 }}>
          {focused ? <StatusBar style="light" /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', letterSpacing: 0.8, color: UI.yellow }}>EZE-TECH PRO</Text>
              <Text accessibilityRole="header" numberOfLines={2} style={{ fontSize: 28, fontWeight: '800', color: '#fff' }}>{first ? t('Hi, {name}', { name: first }) : t('Hi!')}</Text>
              {stats?.rating_avg != null && stats.rating_count > 0 ? (
                <Text style={{ fontSize: 15, color: UI.onNight }}><Text style={{ color: UI.yellow }}>★ </Text>{stats.rating_avg.toFixed(1)} · {t('{n} ratings', { n: stats.rating_count })}</Text>
              ) : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={t('My profile')} onPress={() => router.push('/profile')}>
              <Avatar name={profile?.full_name ?? stats?.full_name} uri={profile?.avatar_url} size={56} />
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: UI.nightSoft, borderRadius: 20, padding: 16 }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: online ? '#7CC274' : '#8A958D' }} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: '#fff' }}>{online ? t('You are online') : t('You are offline')}</Text>
              <Text style={{ fontSize: 14, lineHeight: 19, color: UI.onNight }}>
                {online ? t('Nearby requests will ring here.') : approved ? t('Go online to start receiving requests.') : t('You can go online once you are approved.')}
              </Text>
            </View>
            <Switch accessibilityLabel={t('Available for jobs')} value={online} onValueChange={toggleOnline} disabled={busy || (!approved && !online)} trackColor={{ true: UI.green, false: '#5A665E' }} thumbColor="#fff" />
          </View>
        </View>
      }
    >
      {offer && (
        <Card style={{ borderRadius: 20, borderWidth: 2, borderColor: UI.yellow, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <Badge label={t('New request')} tone="yellow" />
            <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: UI.yellow, borderRadius: 14, paddingVertical: 6, paddingHorizontal: 12 }}>
              <Icon name="time-outline" size={20} />
              <Text style={{ fontSize: 20, fontWeight: '800', color: UI.ink }}>{t('{n} s left', { n: secondsLeft })}</Text>
            </View>
          </View>
          <Text style={{ fontSize: 22, fontWeight: '800', color: UI.ink }}>{offer.title}</Text>
          {offer.description ? <Body muted>{offer.description}</Body> : null}
          {offer.ai_summary ? <Body muted>{t('AI summary: {text}', { text: offer.ai_summary })}</Body> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Stat label={t('You earn')} value={formatPrice(offer.payout_cents, offer.currency)} />
            {offer.delivery_mode === 'remote' ? <Stat label={t('Visit')} value={t('Remote')} /> : (
              <>
                <Stat label={t('Distance')} value={offer.distance_m != null ? `${(offer.distance_m / 1000).toFixed(1)} km` : '—'} />
                <Stat label={t('Travel time')} value={`${offer.eta_minutes ?? '?'} min`} />
              </>
            )}
          </View>
          <Text style={{ color: UI.muted }}>{t('Paid to you through the app. Never accept cash.')}</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Button label={t('Accept')} onPress={() => respond(true)} busy={busy} /></View>
            <View style={{ flex: 1 }}><Button label={t('Decline')} onPress={() => respond(false)} disabled={busy} variant="secondary" /></View>
          </View>
        </Card>
      )}

      {job && (
        <>
          <SectionLabel>{t('Job in progress')}</SectionLabel>
          <ActiveJobCard job={job} onChange={() => void loadJob()} />
        </>
      )}

      {profile && !approved && <FinishProfile profile={profile} payoutsReady={payoutsReady} />}
      {approved && !payoutsReady && (
        <Card tone="yellow">
          <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{t('Set up your payout account')}</Text>
          <Body>{t('So you can get paid')}</Body>
          <Button label={t('Set up payouts')} onPress={() => router.push('/payouts')} />
        </Card>
      )}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Number value={String(stats?.completed ?? 0)} label={t('Jobs done')} onPress={() => router.push('/jobs')} />
        <Number value={String(stats?.active ?? 0)} label={t('In progress')} onPress={() => router.push('/jobs')} />
        <Number value={formatPrice(stats?.week_cents ?? 0, cur)} label={t('Last 7 days')} onPress={() => router.push('/earnings')} />
        <Number value={formatPrice(stats?.waiting_cents ?? 0, cur)} label={t('Waiting for payout')} onPress={() => router.push('/earnings')} />
      </View>
      {approved && <Button label={t('See my jobs')} variant="secondary" onPress={() => router.push('/jobs')} />}
    </Page>
  );
}
