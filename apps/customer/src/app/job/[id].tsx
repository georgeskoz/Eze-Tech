import type { Candidate, Job } from '@eze/client';
import { BRAND, formatPrice } from '@eze/client';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { printInvoice, shareInvoice } from '@/lib/invoice';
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
  cancelled: 'Cancelled',
  expired: 'No technician was available. Please try again.',
};

export default function JobScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [job, setJob] = useState<Job | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const j = await api.jobs.get(id);
    setJob(j);
    if (j.status === 'searching' && j.match_mode === 'customer_pick') setCandidates(await api.jobs.candidates(id));
    else setCandidates([]);
  }, [id]);

  useEffect(() => {
    refresh().catch((e) => Alert.alert('Error', e.message));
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
      Alert.alert('Not available', (e as Error).message);
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  if (!job) return <Screen><Body muted>Loading…</Body></Screen>;
  return (
    <Screen>
      <Stack.Screen options={{ title: job.title }} />
      <Title>{STATUS_TEXT[job.status] ?? job.status}</Title>
      <Body muted>
        {job.delivery_mode === 'remote' ? 'Remote support' : 'On-site visit'} · {formatPrice(job.price_cents, job.currency)} flat price, paid by card in the app
      </Body>
      {candidates.length > 0 && <Body muted>Pick a technician. They have 30 seconds to accept.</Body>}
      <FlatList
        data={candidates}
        keyExtractor={(c) => c.technicianId}
        contentContainerStyle={{ gap: 10 }}
        renderItem={({ item }) => (
          <Pressable onPress={() => pick(item)} disabled={!!busy} style={{ backgroundColor: BRAND.surface, borderRadius: 14, padding: 14, gap: 4, opacity: busy && busy !== item.technicianId ? 0.5 : 1 }}>
            <Text style={{ fontSize: 17, fontWeight: '600' }}>{item.name ?? 'Technician'}</Text>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Text>★ {item.ratingAvg?.toFixed(1) ?? 'New'} ({item.ratingCount})</Text>
              <Text>{item.distanceKm == null ? 'Remote' : `${item.etaMinutes} min away`}</Text>
              <Text>{formatPrice(item.priceCents, job.currency)}</Text>
            </View>
            <Text style={{ color: BRAND.green }}>{item.matchScore}% match</Text>
          </Pressable>
        )}
      />
      {['completed', 'paid', 'reviewed'].includes(job.status) && (
        <>
          <Button label="Email or share invoice" onPress={() => shareInvoice(id).catch((e) => Alert.alert('Invoice', e.message))} />
          <Button label="Print invoice" variant="secondary" onPress={() => printInvoice(id).catch((e) => Alert.alert('Invoice', e.message))} />
        </>
      )}
      {job.status === 'pending_completion' && <Button label="Confirm job is done" onPress={() => api.jobs.setStatus(id, 'completed').then(refresh)} />}
      {['draft', 'searching', 'offered', 'accepted', 'en_route', 'arrived'].includes(job.status) && (
        <Button label="Cancel request" variant="secondary" onPress={() => api.jobs.cancel(id).then(refresh)} />
      )}
    </Screen>
  );
}
