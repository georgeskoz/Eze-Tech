import type { Dispute, DisputeReason } from '@eze/client';
import { BRAND, DISPUTE_REASONS, formatPrice, t } from '@eze/client';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Field } from '@/lib/ui';

const OUTCOME_TEXT: Record<string, string> = {
  refund_full: 'Full refund',
  refund_partial: 'Partial refund',
  no_refund: 'No refund',
  other: 'Resolved',
};

/** "Report a problem" after a job ends (up to 14 days), and the status of earlier reports. */
export function ReportProblem({ jobId, currency }: { jobId: string; currency: string }) {
  const [reports, setReports] = useState<Dispute[]>([]);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<DisputeReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.jobs.disputes(jobId).then(setReports).catch(() => {}), [jobId]);
  useEffect(() => void load(), [load]);

  async function send() {
    if (!reason) return Alert.alert(t('Report a problem'), t('Please choose what went wrong.'));
    if (details.trim().length < 10) return Alert.alert(t('Report a problem'), t('Please tell us a bit more (at least 10 characters).'));
    setBusy(true);
    try {
      await api.jobs.reportProblem(jobId, reason, details.trim());
      setOpen(false);
      setDetails('');
      setReason(null);
      await load();
      Alert.alert(t('Thanks'), t('We received your report. Our team will look at it and get back to you in the app.'));
    } catch (e) {
      Alert.alert(t("Couldn't send"), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const hasOpen = reports.some((r) => r.status === 'open');
  return (
    <View style={{ gap: 10 }}>
      {reports.map((r) => (
        <View key={r.id} style={{ backgroundColor: BRAND.surface, borderRadius: 14, padding: 14, gap: 4 }}>
          <Text style={{ fontWeight: '600' }}>
            {r.status === 'open' ? t('Problem reported: we are looking into it') : t('Problem resolved: {outcome}', { outcome: t(OUTCOME_TEXT[r.outcome ?? 'other']!) })}
          </Text>
          <Body muted>{t(DISPUTE_REASONS[r.reason])}</Body>
          {r.refund_cents ? (
            <Body>
              {r.refund_status === 'done' ? t('Refund of {amount} sent to your card', { amount: formatPrice(r.refund_cents, currency) }) : t('Refund of {amount} on its way to your card', { amount: formatPrice(r.refund_cents, currency) })}
            </Body>
          ) : null}
          {r.resolution_note ? <Body>{r.resolution_note}</Body> : null}
        </View>
      ))}
      {!hasOpen && !open && <Button label={t('Report a problem')} variant="secondary" onPress={() => setOpen(true)} />}
      {open && (
        <View style={{ gap: 8 }}>
          <Body>{t('What went wrong?')}</Body>
          {(Object.keys(DISPUTE_REASONS) as DisputeReason[]).map((k) => (
            <Pressable
              key={k}
              onPress={() => setReason(k)}
              style={{ padding: 12, borderRadius: 12, borderWidth: 1, borderColor: reason === k ? BRAND.green : '#E5E5E0', backgroundColor: reason === k ? '#EEF5EC' : BRAND.surface }}
            >
              <Text>{t(DISPUTE_REASONS[k])}</Text>
            </Pressable>
          ))}
          <Field value={details} onChangeText={setDetails} placeholder={t('Tell us what happened')} multiline maxLength={2000} style={{ minHeight: 90 }} />
          <Button label={t('Send report')} onPress={send} busy={busy} />
          <Button label={t('Never mind')} variant="secondary" onPress={() => setOpen(false)} />
        </View>
      )}
    </View>
  );
}
