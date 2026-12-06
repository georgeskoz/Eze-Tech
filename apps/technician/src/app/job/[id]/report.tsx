import type { CompletionOutcome } from '@eze/client';
import { COMPLETION_OUTCOMES, t } from '@eze/client';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Choice, Field, Hero, Page } from '@/lib/ui';

/**
 * Finishing a job (old provider "Report"): what happened, then the customer is asked to confirm and pay.
 * The customer sees this report with the job.
 */
export default function Report() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [outcome, setOutcome] = useState<CompletionOutcome | null>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  async function send() {
    if (!outcome) return;
    setBusy(true);
    try {
      await api.technician.report(id, outcome, notes.trim() || undefined);
      await api.jobs.setStatus(id, 'pending_completion');
      router.back();
    } catch (e) {
      Alert.alert(t('Could not update the job'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page header footer={<Button label={t('Send report and finish')} icon="checkmark-done" disabled={!outcome || (outcome === 'other' && notes.trim().length < 3)} busy={busy} onPress={send} />}>
      <Stack.Screen options={{ title: t('Finish the job') }} />
      <Hero icon="clipboard-outline" title={t('How did it go?')} subtitle={t('The customer sees this and is then asked to confirm the job is done.')} />
      {COMPLETION_OUTCOMES.map((o) => (
        <Choice key={o.value} label={t(o.label)} selected={outcome === o.value} onPress={() => setOutcome(o.value)} />
      ))}
      <Field
        label={outcome === 'other' ? t('Please say what happened') : t('Notes for the customer (optional)')}
        value={notes}
        onChangeText={setNotes}
        maxLength={1000}
        multiline
        placeholder={outcome === 'parts_needed' ? t('Which part, and roughly what it costs') : t('What you did, and any advice')}
      />
      <Body muted>{t('Never take cash. The customer pays in the app when they confirm.')}</Body>
    </Page>
  );
}
