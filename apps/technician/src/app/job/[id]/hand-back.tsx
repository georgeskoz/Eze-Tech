import type { ActiveJob, HandBackReason } from '@eze/client';
import { HANDBACK_REASONS, t } from '@eze/client';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Choice, Field, Hero, Page } from '@/lib/ui';

/**
 * "I can't do this job": the technician hands the job back and it goes to the next available technician.
 * The customer keeps the same card hold and is told right away.
 */
export default function HandBack() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [job, setJob] = useState<ActiveJob | null>(null);
  const [reason, setReason] = useState<HandBackReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.technician.job(id).then(setJob).catch(() => setJob(null));
  }, [id]);

  const inReview = !!job?.review_until && new Date(job.review_until).getTime() > Date.now();

  async function send() {
    if (!reason) return;
    setBusy(true);
    try {
      await api.technician.handBack(id, reason, note.trim() || undefined);
      router.dismissTo('/');
    } catch (e) {
      Alert.alert(t('Could not update the job'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page
      header
      footer={<Button label={t('Hand the job back')} variant="danger" icon="return-up-back" disabled={!reason || (reason === 'other' && note.trim().length < 3)} busy={busy} onPress={send} />}
    >
      <Stack.Screen options={{ title: t("I can't do this job") }} />
      <Hero icon="return-up-back-outline" title={t("Why can't you do it?")} subtitle={job?.kind === 'package' ? t('The delivery goes to the next available courier. The customer is told right away.') : t('The job goes to the next available technician. The customer is told right away.')} />
      {HANDBACK_REASONS.filter((r) => job?.kind !== 'package' || (r.value !== 'cant_fix' && r.value !== 'not_my_skills')).map((r) => (
        <Choice key={r.value} label={t(r.label)} selected={reason === r.value} onPress={() => setReason(r.value)} />
      ))}
      <Field
        label={reason === 'other' ? t('Please say why') : t('Anything Eze Tech should know (optional)')}
        value={note}
        onChangeText={setNote}
        maxLength={500}
        multiline
      />
      <Body muted>
        {inReview
          ? t("You're still in your review time, so this won't count against you.")
          : t('Your review time is over, so this counts as a cancellation and can lower your ranking.')}
      </Body>
    </Page>
  );
}
