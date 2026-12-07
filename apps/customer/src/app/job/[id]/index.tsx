import type { Candidate, Job, PaymentSummary, Tracking } from '@eze/client';
import { COMPLETION_OUTCOMES, formatPrice, t } from '@eze/client';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Pressable, Text, View } from 'react-native';
import { printInvoice, shareInvoice } from '@/lib/invoice';
import { RateTechnician } from '@/lib/RateTechnician';
import { ReportProblem } from '@/lib/ReportProblem';
import { TechnicianCard } from '@/lib/TechnicianCard';
import { api, supabase } from '@/lib/supabase';
import { Avatar, Badge, Body, Button, Card, Hero, Icon, Page, Stars, Subtitle, UI } from '@/lib/ui';

const STATUS_TEXT: Record<string, string> = {
  searching: 'Looking for a technician',
  offered: 'Waiting for the technician to accept (up to 30 seconds)',
  accepted: 'Your technician accepted',
  en_route: 'Your technician is on the way',
  arrived: 'Your technician has arrived',
  in_progress: 'Work in progress',
  pending_completion: 'The technician marked the job done. Please confirm.',
  completed: 'Job complete',
  paid: 'Job complete and paid',
  reviewed: 'Job complete and paid',
  cancelled: 'Cancelled',
  expired: 'No technician was available. Please try again.',
};

/** What happened on the customer's card. */
const PAYMENT_TEXT: Record<string, string> = {
  authorized: '{total} is held on your card. You are charged only when you confirm the job is done.',
  captured: '{total} charged to your card.',
  released: 'The hold on your card was released. Nothing was charged.',
  failed: 'We could not charge your card. Our team will contact you.',
  partially_refunded: '{refunded} was refunded to your card.',
  refunded: '{refunded} was refunded to your card.',
};

const STATUS_ICON: Record<string, Parameters<typeof Icon>[0]['name']> = {
  searching: 'search', offered: 'notifications-outline', accepted: 'checkmark-circle-outline', en_route: 'car-outline',
  arrived: 'location-outline', in_progress: 'construct-outline', pending_completion: 'help-circle-outline',
  completed: 'checkmark-done-circle-outline', paid: 'checkmark-done-circle-outline', reviewed: 'checkmark-done-circle-outline',
  cancelled: 'close-circle-outline', expired: 'time-outline',
};

/** A gently pulsing dot while we look for technicians nearby. */
function Pulse() {
  const v = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 800, useNativeDriver: true }),
      Animated.timing(v, { toValue: 0.4, duration: 800, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: UI.green, opacity: v, transform: [{ scale: v }] }} />;
}

/** One technician on the "Choose your technician" list (the old "Technician Listing"). */
function CandidateCard({ c, currency, busy, onHire, onProfile }: { c: Candidate; currency: string; busy: boolean; onHire: () => void; onProfile: () => void }) {
  return (
    <Card>
      <Pressable accessibilityRole="button" onPress={onProfile} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <Avatar name={c.name} uri={c.avatarUrl} size={54} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{c.name ?? t('Technician')}</Text>
          <Stars avg={c.ratingAvg} count={c.ratingCount} />
          <Text style={{ color: UI.muted }}>
            {c.distanceKm == null ? t('Remote') : t('{n} min away', { n: c.etaMinutes })}
            {c.distanceKm != null ? ` · ${c.distanceKm} km` : ''}
            {c.priceCents != null ? ` · ${formatPrice(c.priceCents, currency)}` : ''}
          </Text>
        </View>
        <Badge label={t('{n}% match', { n: c.matchScore })} tone="green" />
      </Pressable>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Button label={t('Profile')} variant="secondary" onPress={onProfile} /></View>
        <View style={{ flex: 1 }}><Button label={t('Hire now')} variant="green" busy={busy} onPress={onHire} /></View>
      </View>
    </Card>
  );
}

export default function JobScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [job, setJob] = useState<Job | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [tracking, setTracking] = useState<Tracking | null>(null);
  const [payment, setPayment] = useState<PaymentSummary | null>(null);

  const refresh = useCallback(async () => {
    const j = await api.jobs.get(id);
    setJob(j);
    if (j.status === 'searching' && j.match_mode === 'customer_pick') setCandidates(await api.jobs.candidates(id));
    else setCandidates([]);
    if (j.assigned_technician_id) setTracking(await api.jobs.tracking(id));
    setPayment(await api.jobs.payment(id).catch(() => null));
  }, [id]);

  // While the technician drives over, refresh their distance every 15 seconds.
  useEffect(() => {
    if (!job || job.delivery_mode !== 'onsite' || !['accepted', 'en_route'].includes(job.status)) return;
    const timer = setInterval(() => void api.jobs.tracking(id).then(setTracking).catch(() => {}), 15_000);
    return () => clearInterval(timer);
  }, [id, job]);

  // While searching, technicians come online and move: refresh the list every 20 seconds.
  useEffect(() => {
    if (job?.status !== 'searching') return;
    const timer = setInterval(() => void refresh().catch(() => {}), 20_000);
    return () => clearInterval(timer);
  }, [job?.status, refresh]);

  async function act(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      Alert.alert(t('Something went wrong'), (e as Error).message);
    } finally {
      setBusy(null);
      await refresh().catch(() => {});
    }
  }

  useEffect(() => {
    refresh().catch((e) => Alert.alert(t('Error'), e.message));
    // Live updates: job status changes and offers on this job (RLS limits rows to this customer).
    const ch = supabase
      .channel(`job-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'jobs', filter: `id=eq.${id}` }, () => void refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'job_offers', filter: `job_id=eq.${id}` }, () => void refresh())
      .subscribe();
    return () => void supabase.removeChannel(ch);
  }, [id, refresh]);

  async function pick(c: Candidate) {
    setBusy(c.technicianId);
    try {
      await api.jobs.pick(id, c.technicianId);
      await refresh();
    } catch (e) {
      Alert.alert(t('Not available'), (e as Error).message);
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  if (!job) {
    return <Page header><ActivityIndicator color={UI.green} /></Page>;
  }
  const searching = job.status === 'searching';
  const done = ['completed', 'paid', 'reviewed'].includes(job.status);
  return (
    <Page header>
      <Stack.Screen options={{ title: job.title }} />
      <Hero
        icon={STATUS_ICON[job.status] ?? 'information-circle-outline'}
        tone={done ? 'green' : 'yellow'}
        title={STATUS_TEXT[job.status] ? t(STATUS_TEXT[job.status]!) : job.status}
        subtitle={`${job.delivery_mode === 'remote' ? t('Remote support') : t('On-site visit')} · ${t('{price} flat price, paid by card in the app', { price: formatPrice(job.price_cents, job.currency) })}`}
      />
      {payment?.enabled && payment.total_cents != null && PAYMENT_TEXT[payment.status] && (
        <Card tone="yellow" style={{ flexDirection: 'row', gap: 10 }}>
          <Icon name="card-outline" />
          <Text style={{ flex: 1, color: UI.ink, lineHeight: 21 }}>
            {t(PAYMENT_TEXT[payment.status]!, {
              total: formatPrice(payment.total_cents, payment.currency ?? job.currency),
              refunded: formatPrice(payment.refunded_cents, payment.currency ?? job.currency),
            })}
          </Text>
        </Card>
      )}

      {searching && (job.handback_count ?? 0) > 0 && (
        <Card tone="yellow" style={{ flexDirection: 'row', gap: 10 }}>
          <Icon name="information-circle-outline" />
          <Text style={{ flex: 1, color: UI.ink, lineHeight: 21 }}>
            {t("Your first technician couldn't take this job. Your card hold stays the same and nothing extra is charged.")}
          </Text>
        </Card>
      )}
      {searching && job.match_mode === 'customer_pick' && (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pulse />
            <Subtitle>{candidates.length ? t('Choose your technician') : t('Looking for technicians near you…')}</Subtitle>
          </View>
          {candidates.length > 0 && <Body muted>{t('Tap Hire now. They have 30 seconds to accept; if they don\'t, choose another.')}</Body>}
          {candidates.map((c) => (
            <CandidateCard
              key={c.technicianId}
              c={c}
              currency={job.currency}
              busy={busy === c.technicianId}
              onHire={() => void pick(c)}
              onProfile={() => router.push({ pathname: '/job/[id]/tech/[techId]', params: { id, techId: c.technicianId } })}
            />
          ))}
        </>
      )}
      {searching && job.match_mode === 'auto' && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Pulse />
          <Body>{t('We are asking the best technician near you.')}</Body>
        </View>
      )}

      <TechnicianCard job={job} tracking={tracking} />
      {job.completion_outcome && (
        <Card tone="green">
          <Text style={{ fontWeight: '700', color: UI.muted }}>{t("Technician's report")}</Text>
          <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t(COMPLETION_OUTCOMES.find((o) => o.value === job.completion_outcome)?.label ?? job.completion_outcome)}</Text>
          {job.completion_notes ? <Body>{job.completion_notes}</Body> : null}
        </Card>
      )}
      {job.assigned_technician_id && ['accepted', 'en_route', 'arrived', 'in_progress', 'pending_completion'].includes(job.status) && (
        <Button
          label={t('Message {name}', { name: tracking?.technician?.name ?? t('your technician') })}
          variant="secondary"
          icon="chatbubble-ellipses-outline"
          onPress={() => router.push({ pathname: '/chat/[id]', params: { id, name: tracking?.technician?.name ?? '' } })}
        />
      )}
      {job.status === 'pending_completion' && (
        <>
          <Button label={t('Yes, everything works')} variant="green" busy={busy === 'confirm'} onPress={() => act('confirm', () => api.jobs.setStatus(id, 'completed'))} />
          <Button label={t('Not finished yet')} variant="secondary" busy={busy === 'reopen'} onPress={() => act('reopen', () => api.jobs.setStatus(id, 'in_progress'))} />
        </>
      )}
      {['completed', 'paid'].includes(job.status) && !job.has_review && tracking?.technician && (
        <RateTechnician jobId={id} name={tracking.technician.name} onDone={() => void refresh()} />
      )}
      {job.has_review && <Body muted center>{t('Thanks for your rating!')}</Body>}
      {done && (
        <>
          <Button label={t('Email or share invoice')} icon="share-outline" onPress={() => shareInvoice(id).catch((e) => Alert.alert(t('Invoice'), e.message))} />
          <Button label={t('Print invoice')} variant="secondary" icon="print-outline" onPress={() => printInvoice(id).catch((e) => Alert.alert(t('Invoice'), e.message))} />
        </>
      )}
      {job.assigned_technician_id && ['completed', 'paid', 'cancelled'].includes(job.status) && <ReportProblem jobId={id} currency={job.currency} />}
      {['draft', 'searching', 'offered', 'accepted', 'en_route', 'arrived'].includes(job.status) && (
        <Button label={t('Cancel request')} variant="ghost" busy={busy === 'cancel'} onPress={() => act('cancel', () => api.jobs.cancel(id))} />
      )}
    </Page>
  );
}
