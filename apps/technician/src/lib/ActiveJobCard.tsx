import type { ActiveJob, JobStatus } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import { router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { Alert, Linking, Platform, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Badge, Body, Button, Card, Icon, type IconName, Stat, UI } from '@/lib/ui';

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

  const pair = (a: ReactNode, b: ReactNode) => (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}>{a}</View>
      <View style={{ flex: 1 }}>{b}</View>
    </View>
  );
  const message = (
    <Button
      label={t('Message')}
      icon="chatbubble-outline"
      variant="secondary"
      onPress={() => router.push({ pathname: '/chat/[id]', params: { id: job.id, name: job.customer_first_name ?? '' } })}
    />
  );
  return (
    <Card style={{ borderRadius: 20, gap: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
        <Text style={{ flex: 1, fontSize: 20, fontWeight: '800', color: UI.ink }}>{job.title}</Text>
        <View style={{ flexShrink: 1 }}><Badge label={STATUS_TEXT[job.status] ? t(STATUS_TEXT[job.status]!) : job.status} tone="yellow" /></View>
      </View>
      {job.description && !detail ? <Body muted>{job.description}</Body> : null}
      {job.ai_summary && !detail ? <Body muted>{t('AI summary: {text}', { text: job.ai_summary })}</Body> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label={t('Customer')} value={job.customer_first_name ?? '—'} />
        <Stat label={t('Visit')} value={job.delivery_mode === 'remote' ? t('Remote') : t('On site')} />
        <Stat label={t('You earn')} value={formatPrice(job.payout_cents, job.currency)} />
      </View>
      {job.business_name ? <Line icon="business-outline" text={job.business_name} /> : null}
      {job.delivery_mode === 'remote'
        ? <Line icon="desktop-outline" text={t('Remote support: contact the customer through the app to start the session.')} />
        : <Line icon="location-outline" text={job.address_text ?? t('Location shared on the map')} />}
      <Line icon="card-outline" text={t('Paid to you through the app. Never accept cash.')} />
      {job.status === 'accepted' && job.review_until && new Date(job.review_until).getTime() > Date.now() && (
        <View style={{ backgroundColor: UI.yellowSoft, borderRadius: 14, padding: 14 }}>
          <Body>
            {t('Take a few minutes to read the job and message {name} if you have questions. Until {time} you can hand it back without it counting against you.', {
              name: job.customer_first_name ?? t('the customer'),
              time: new Date(job.review_until).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }),
            })}
          </Body>
        </View>
      )}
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
      {job.delivery_mode === 'onsite' && ['accepted', 'en_route'].includes(job.status)
        ? pair(<Button label={t('Directions')} icon="navigate-outline" variant="secondary" onPress={() => openMaps(job)} />, message)
        : message}
      {job.status === 'pending_completion' && <Body muted>{t("The customer has been asked to confirm. You'll be notified.")}</Body>}
      {!detail && <Button label={t('Job details')} variant="ghost" icon="document-text-outline" onPress={() => router.push({ pathname: '/job/[id]', params: { id: job.id } })} />}
      {['accepted', 'en_route', 'arrived'].includes(job.status) && (
        <Button label={t("I can't do this job")} variant="danger" busy={busy} onPress={() => router.push({ pathname: '/job/[id]/hand-back', params: { id: job.id } })} />
      )}
    </Card>
  );
}

function Line({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Icon name={icon} size={20} color={UI.forest} />
      <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: UI.ink }}>{text}</Text>
    </View>
  );
}
