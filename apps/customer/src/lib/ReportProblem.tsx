import type { Dispute, DisputeReason, JobKind } from '@eze/client';
import { DISPUTE_REASONS, formatPrice, PACKAGE_PROBLEMS, REPAIR_PROBLEMS, t } from '@eze/client';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Choice, Field, SectionLabel, UI } from '@/lib/ui';

const OUTCOME_TEXT: Record<string, string> = {
  refund_full: 'Full refund',
  refund_partial: 'Partial refund',
  no_refund: 'No refund',
  other: 'Resolved',
};

/** "Report a problem" after a job ends (up to 14 days), and the status of earlier reports. */
export function ReportProblem({ jobId, currency, kind = 'service' }: { jobId: string; currency: string; kind?: JobKind }) {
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
        <Card key={r.id}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>
            {r.status === 'open' ? t('Problem reported: we are looking into it') : t('Problem resolved: {outcome}', { outcome: t(OUTCOME_TEXT[r.outcome ?? 'other']!) })}
          </Text>
          <Body muted>{t(DISPUTE_REASONS[r.reason])}</Body>
          {r.refund_cents ? (
            <Body>
              {r.refund_status === 'done' ? t('Refund of {amount} sent to your card', { amount: formatPrice(r.refund_cents, currency) }) : t('Refund of {amount} on its way to your card', { amount: formatPrice(r.refund_cents, currency) })}
            </Body>
          ) : null}
          {r.resolution_note ? <Body>{r.resolution_note}</Body> : null}
        </Card>
      ))}
      {!hasOpen && !open && <Button label={t('Report a problem')} variant="ghost" onPress={() => setOpen(true)} />}
      {open && (
        <View style={{ gap: 12 }}>
          <SectionLabel>{t('What went wrong?')}</SectionLabel>
          {(kind === 'package' ? PACKAGE_PROBLEMS : REPAIR_PROBLEMS).map((k) => (
            <Choice key={k} label={t(DISPUTE_REASONS[k])} selected={reason === k} onPress={() => setReason(k)} />
          ))}
          <Field label={t('Tell us more')} value={details} onChangeText={setDetails} placeholder={t('Tell us what happened')} multiline maxLength={2000} style={{ minHeight: 90 }} />
          <Body muted>{t('Our team reviews every report.')}</Body>
          <Button label={t('Send report')} onPress={send} busy={busy} />
          <Button label={t('Never mind')} variant="ghost" onPress={() => setOpen(false)} />
        </View>
      )}
    </View>
  );
}
