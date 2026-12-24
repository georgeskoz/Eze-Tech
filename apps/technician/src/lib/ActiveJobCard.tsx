import type { ActiveJob, JobStatus } from '@eze/client';
import { BRAND, formatPrice, locale, t } from '@eze/client';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Platform, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button } from '@/lib/ui';

/** The next step the technician can take, by job status. Remote jobs skip the drive. */
function nextStep(job: ActiveJob): { to: JobStatus; label: string } | null {
  switch (job.status) {
    case 'accepted':
      return job.delivery_mode === 'remote' ? { to: 'in_progress', label: t('Start remote session') } : { to: 'en_route', label: t("I'm on my way") };
    case 'en_route':
      return { to: 'arrived', label: t("I've arrived") };
    case 'arrived':
      return { to: 'in_progress', label: t('Start the work') };
    case 'in_progress':
      return { to: 'pending_completion', label: t('Job is done') };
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

export function ActiveJobCard({ job, onChange, detail }: { job: ActiveJob; onChange: () => void; detail?: boolean }) {
  const [busy, setBusy] = useState(false);
  const step = nextStep(job);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      onChange();
    } catch (e) {
      Alert.alert(t('Could not update the job'), (e as Error).message);
      onChange();
    } finally {
      setBusy(false);
    }
  }

  const customer = job.business_name
    ? t('{name} at {business}', { name: job.customer_first_name ?? t('Contact'), business: job.business_name })
    : job.customer_first_name ?? t('Customer');
  return (
    <View style={{ backgroundColor: BRAND.surface, borderRadius: 18, padding: 18, gap: 10, borderWidth: 2, borderColor: BRAND.green }}>
      <Text style={{ color: BRAND.green, fontWeight: '700' }}>{STATUS_TEXT[job.status] ? t(STATUS_TEXT[job.status]!) : job.status}</Text>
      <Text style={{ fontSize: 20, fontWeight: '700' }}>{job.title}</Text>
      <Body>{customer}</Body>
      {job.description ? <Body muted>{job.description}</Body> : null}
      {job.ai_summary ? <Body muted>{t('AI summary: {text}', { text: job.ai_summary })}</Body> : null}
      {job.delivery_mode === 'remote' ? (
        <Body>{t('Remote support: contact the customer through the app to start the session.')}</Body>
      ) : (
        <Body>{job.address_text ?? t('Location shared on the map')}</Body>
      )}
      {job.status === 'accepted' && job.review_until && new Date(job.review_until).getTime() > Date.now() && (
        <View style={{ backgroundColor: '#FFF7D6', borderRadius: 12, padding: 12 }}>
          <Body>
            {t('Take a few minutes to read the job and message {name} if you have questions. Until {time} you can hand it back without it counting against you.', {
              name: job.customer_first_name ?? t('the customer'),
              time: new Date(job.review_until).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }),
            })}
          </Body>
        </View>
      )}
      <Body>{t('You earn {amount}, paid through the app. Never accept cash.', { amount: formatPrice(job.payout_cents, job.currency) })}</Body>
      {job.delivery_mode === 'onsite' && ['accepted', 'en_route'].includes(job.status) && (
        <Button label={t('Directions')} variant="secondary" onPress={() => openMaps(job)} />
      )}
      <Button
        label={t('Message {name}', { name: job.customer_first_name ?? t('the customer') })}
        variant="secondary"
        onPress={() => router.push({ pathname: '/chat/[id]', params: { id: job.id, name: job.customer_first_name ?? '' } })}
      />
      {step && (
        <Button
          label={step.label}
          busy={busy}
          onPress={() =>
            step.to === 'pending_completion'
              ? router.push({ pathname: '/job/[id]/report', params: { id: job.id } })
              : void run(() => api.jobs.setStatus(job.id, step.to))
          }
        />
      )}
      {!detail && <Button label={t('Job details')} variant="ghost" icon="document-text-outline" onPress={() => router.push({ pathname: '/job/[id]', params: { id: job.id } })} />}
      {job.status === 'pending_completion' && <Body muted>{t("The customer has been asked to confirm. You'll be notified.")}</Body>}
      {['accepted', 'en_route', 'arrived'].includes(job.status) && (
        <Button label={t("I can't do this job")} variant="danger" busy={busy} onPress={() => router.push({ pathname: '/job/[id]/hand-back', params: { id: job.id } })} />
      )}
    </View>
  );
}
