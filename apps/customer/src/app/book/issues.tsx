import { t } from '@eze/client';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { booking, useBooking } from '@/lib/booking';
import { api } from '@/lib/supabase';
import { Body, Button, Choice, Field, Page, Steps, Title, UI } from '@/lib/ui';

/** Step 2: "What's going on?" Tick one or more issues (or type something else). */
export default function Issues() {
  const { skipFixes } = useLocalSearchParams<{ skipFixes?: string }>();
  const b = useBooking();
  const [loading, setLoading] = useState(true);
  const [other, setOther] = useState(b.otherIssue.length > 0);

  useEffect(() => {
    if (!b.service) return;
    api.issues(b.service.id)
      .then((issues) => booking.set({ issues }))
      .catch(() => booking.set({ issues: [] }))
      .finally(() => setLoading(false));
  }, [b.service]);

  const toggle = (id: string) =>
    booking.set({ issueIds: b.issueIds.includes(id) ? b.issueIds.filter((x) => x !== id) : [...b.issueIds, id] });

  const withFixes = b.issues.filter((i) => b.issueIds.includes(i.id) && i.solutions.length > 0);
  function next() {
    if (!other && b.otherIssue) booking.set({ otherIssue: '' });
    if (withFixes.length > 0 && skipFixes !== '1') router.push('/book/fixes');
    else router.push('/book/details');
  }
  const ready = b.issueIds.length > 0 || (other && b.otherIssue.trim().length > 2) || (!loading && b.issues.length === 0);

  return (
    <Page header footer={<Button label={t('Next')} icon="arrow-forward" disabled={!ready} onPress={next} />}>
      <Steps current={1} total={5} label={t('Step {n} of {total}', { n: 2, total: 5 })} />
      <Title>{t("What's going on?")}</Title>
      <Body muted>{b.service ? t('{service}: tick everything that applies.', { service: b.service.name }) : ''}</Body>
      {loading && <ActivityIndicator color={UI.green} />}
      {b.issues.map((i) => (
        <Choice key={i.id} multi label={i.name} selected={b.issueIds.includes(i.id)} onPress={() => toggle(i.id)} />
      ))}
      {!loading && (
        <Choice multi label={b.issues.length ? t('Something else') : t('Tell us what is happening')} selected={other || b.issues.length === 0} onPress={() => setOther(!other)} />
      )}
      {(other || (!loading && b.issues.length === 0)) && (
        <Field
          value={b.otherIssue}
          onChangeText={(otherIssue) => booking.set({ otherIssue })}
          placeholder={t('Describe the problem in a few words')}
          multiline
          maxLength={500}
        />
      )}
    </Page>
  );
}
