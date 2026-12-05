import type { Candidate, Job, PaymentSummary, Tracking } from '@eze/client';
import { BRAND, formatPrice, t } from '@eze/client';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { printInvoice, shareInvoice } from '@/lib/invoice';
import { RateTechnician } from '@/lib/RateTechnician';
import { ReportProblem } from '@/lib/ReportProblem';
import { TechnicianCard } from '@/lib/TechnicianCard';
import { api, supabase } from '@/lib/supabase';
import { Body, Button, Screen, Title } from '@/lib/ui';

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

  if (!job) return <Screen><Body muted>{t('Loading…')}</Body></Screen>;
  return (
    <Screen>
      <Stack.Screen options={{ title: job.title }} />
      <Title>{STATUS_TEXT[job.status] ? t(STATUS_TEXT[job.status]!) : job.status}</Title>
      <Body muted>
        {job.delivery_mode === 'remote' ? t('Remote support') : t('On-site visit')} · {t('{price} flat price, paid by card in the app', { price: formatPrice(job.price_cents, job.currency) })}
      </Body>
      {payment?.enabled && payment.total_cents != null && PAYMENT_TEXT[payment.status] && (
        <Body muted>
          {t(PAYMENT_TEXT[payment.status]!, {
            total: formatPrice(payment.total_cents, payment.currency ?? job.currency),
            refunded: formatPrice(payment.refunded_cents, payment.currency ?? job.currency),
          })}
        </Body>
      )}
      <TechnicianCard job={job} tracking={tracking} />
      {job.assigned_technician_id && ['accepted', 'en_route', 'arrived', 'in_progress', 'pending_completion'].includes(job.status) && (
        <Button
          label={t('Message {name}', { name: tracking?.technician?.name ?? t('your technician') })}
          variant="secondary"
          onPress={() => router.push({ pathname: '/chat/[id]', params: { id, name: tracking?.technician?.name ?? '' } })}
        />
      )}
      {candidates.length > 0 && <Body muted>{t('Pick a technician. They have 30 seconds to accept.')}</Body>}
      <FlatList
        data={candidates}
        keyExtractor={(c) => c.technicianId}
        contentContainerStyle={{ gap: 10 }}
        renderItem={({ item }) => (
          <Pressable onPress={() => pick(item)} disabled={!!busy} style={{ backgroundColor: BRAND.surface, borderRadius: 14, padding: 14, gap: 4, opacity: busy && busy !== item.technicianId ? 0.5 : 1 }}>
            <Text style={{ fontSize: 17, fontWeight: '600' }}>{item.name ?? t('Technician')}</Text>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Text>★ {item.ratingAvg?.toFixed(1) ?? t('New')} ({item.ratingCount})</Text>
              <Text>{item.distanceKm == null ? t('Remote') : t('{n} min away', { n: item.etaMinutes })}</Text>
              <Text>{formatPrice(item.priceCents, job.currency)}</Text>
            </View>
            <Text style={{ color: BRAND.green }}>{t('{n}% match', { n: item.matchScore })}</Text>
          </Pressable>
        )}
      />
      {['completed', 'paid', 'reviewed'].includes(job.status) && (
        <>
          <Button label={t('Email or share invoice')} onPress={() => shareInvoice(id).catch((e) => Alert.alert(t('Invoice'), e.message))} />
          <Button label={t('Print invoice')} variant="secondary" onPress={() => printInvoice(id).catch((e) => Alert.alert(t('Invoice'), e.message))} />
        </>
      )}
      {['completed', 'paid'].includes(job.status) && !job.has_review && tracking?.technician && (
        <RateTechnician jobId={id} name={tracking.technician.name} onDone={() => void refresh()} />
      )}
      {job.has_review && <Body muted>{t('Thanks for your rating!')}</Body>}
      {job.status === 'pending_completion' && (
        <>
          <Button label={t('Yes, everything works')} busy={busy === 'confirm'} onPress={() => act('confirm', () => api.jobs.setStatus(id, 'completed'))} />
          <Button label={t('Not finished yet')} variant="secondary" busy={busy === 'reopen'} onPress={() => act('reopen', () => api.jobs.setStatus(id, 'in_progress'))} />
        </>
      )}
      {job.assigned_technician_id && ['completed', 'paid', 'cancelled'].includes(job.status) && <ReportProblem jobId={id} currency={job.currency} />}
      {['draft', 'searching', 'offered', 'accepted', 'en_route', 'arrived'].includes(job.status) && (
        <Button label={t('Cancel request')} variant="secondary" busy={busy === 'cancel'} onPress={() => act('cancel', () => api.jobs.cancel(id))} />
      )}
    </Screen>
  );
}
