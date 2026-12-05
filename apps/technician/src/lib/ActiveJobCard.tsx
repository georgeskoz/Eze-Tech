import type { ActiveJob, JobStatus } from '@eze/client';
import { BRAND, formatPrice } from '@eze/client';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Platform, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button } from '@/lib/ui';

/** The next step the technician can take, by job status. Remote jobs skip the drive. */
function nextStep(job: ActiveJob): { to: JobStatus; label: string } | null {
  switch (job.status) {
    case 'accepted':
      return job.delivery_mode === 'remote' ? { to: 'in_progress', label: 'Start remote session' } : { to: 'en_route', label: "I'm on my way" };
    case 'en_route':
      return { to: 'arrived', label: "I've arrived" };
    case 'arrived':
      return { to: 'in_progress', label: 'Start the work' };
    case 'in_progress':
      return { to: 'pending_completion', label: 'Job is done' };
    default:
      return null;
  }
}

const STATUS_TEXT: Partial<Record<JobStatus, string>> = {
  accepted: 'Accepted',
  en_route: 'On your way',
  arrived: 'At the customer',
  in_progress: 'Working',
  pending_completion: 'Waiting for the customer to confirm',
};

function openMaps(job: ActiveJob) {
  if (job.lat == null || job.lng == null) return;
  const label = encodeURIComponent(job.address_text ?? job.title);
  const url = Platform.OS === 'ios'
    ? `http://maps.apple.com/?daddr=${job.lat},${job.lng}&q=${label}`
    : `https://www.google.com/maps/dir/?api=1&destination=${job.lat},${job.lng}`;
  void Linking.openURL(url);
}

export function ActiveJobCard({ job, onChange }: { job: ActiveJob; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const step = nextStep(job);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      onChange();
    } catch (e) {
      Alert.alert('Could not update the job', (e as Error).message);
      onChange();
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    Alert.alert('Cancel this job?', 'The customer will be told and asked to request again. Cancelling often lowers your ranking.', [
      { text: 'Keep the job', style: 'cancel' },
      { text: 'Cancel job', style: 'destructive', onPress: () => void run(() => api.jobs.cancel(job.id, 'Cancelled by technician')) },
    ]);
  }

  const customer = job.business_name ? `${job.customer_first_name ?? 'Contact'} at ${job.business_name}` : job.customer_first_name ?? 'Customer';
  return (
    <View style={{ backgroundColor: BRAND.surface, borderRadius: 18, padding: 18, gap: 10, borderWidth: 2, borderColor: BRAND.green }}>
      <Text style={{ color: BRAND.green, fontWeight: '700' }}>{STATUS_TEXT[job.status] ?? job.status}</Text>
      <Text style={{ fontSize: 20, fontWeight: '700' }}>{job.title}</Text>
      <Body>{customer}</Body>
      {job.description ? <Body muted>{job.description}</Body> : null}
      {job.ai_summary ? <Body muted>AI summary: {job.ai_summary}</Body> : null}
      {job.delivery_mode === 'remote' ? (
        <Body>Remote support: contact the customer through the app to start the session.</Body>
      ) : (
        <Body>{job.address_text ?? 'Location shared on the map'}</Body>
      )}
      <Body>You earn {formatPrice(job.payout_cents, job.currency)}, paid through the app. Never accept cash.</Body>
      {job.delivery_mode === 'onsite' && ['accepted', 'en_route'].includes(job.status) && (
        <Button label="Directions" variant="secondary" onPress={() => openMaps(job)} />
      )}
      <Button
        label={`Message ${job.customer_first_name ?? 'the customer'}`}
        variant="secondary"
        onPress={() => router.push({ pathname: '/chat/[id]', params: { id: job.id, name: job.customer_first_name ?? '' } })}
      />
      {step && <Button label={step.label} busy={busy} onPress={() => run(() => api.jobs.setStatus(job.id, step.to))} />}
      {job.status === 'pending_completion' && <Body muted>The customer has been asked to confirm. You'll be notified.</Body>}
      {['accepted', 'en_route', 'arrived'].includes(job.status) && <Button label="Cancel job" variant="danger" busy={busy} onPress={cancel} />}
    </View>
  );
}
