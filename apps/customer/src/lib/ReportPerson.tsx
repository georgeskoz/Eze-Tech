import { REPORT_REASONS, type ReportReason, t } from '@eze/client';
import { useState } from 'react';
import { Alert, Pressable, Text } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Choice, Field, Icon, Sheet, UI } from '@/lib/ui';

/** The flag at the top of the chat: report the other person to Eze-Tech, and block them if wanted. */
export function ReportPerson({ jobId, name, onBlocked }: { jobId: string; name?: string; onBlocked: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState<'report' | 'block' | null>(null);

  async function send(block: boolean) {
    if (!reason) return Alert.alert(t('Report or block'), t('Please choose what went wrong.'));
    setBusy(block ? 'block' : 'report');
    try {
      await api.jobs.reportPerson(jobId, { reason, details: details.trim() || undefined, block });
      setOpen(false);
      setReason(null);
      setDetails('');
      if (block) onBlocked();
      Alert.alert(t('Thanks for telling us'), block
        ? t('We review reports within 24 hours. This chat is closed and you will not be matched with this person again. The job itself is still open: cancel it if you no longer want it.')
        : t('We review reports within 24 hours.'));
    } catch (e) {
      Alert.alert(t("Couldn't send"), (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Report or block')}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
      >
        <Icon name="flag-outline" color={UI.muted} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)}>
        <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '800', color: UI.ink }}>{name ? t('Report {name}', { name }) : t('Report or block')}</Text>
        {REPORT_REASONS.map((r) => (
          <Choice key={r.value} label={t(r.label)} selected={reason === r.value} onPress={() => setReason(r.value)} />
        ))}
        <Field value={details} onChangeText={setDetails} placeholder={t('Tell us what happened')} maxLength={1000} />
        <Body muted>{t('They are not told who reported them.')}</Body>
        <Button label={t('Report and block')} variant="danger" busy={busy === 'block'} disabled={busy !== null} onPress={() => void send(true)} />
        <Button label={t('Report only')} variant="secondary" busy={busy === 'report'} disabled={busy !== null} onPress={() => void send(false)} />
        <Button label={t('Cancel')} variant="ghost" onPress={() => setOpen(false)} />
      </Sheet>
    </>
  );
}
