import { t } from '@eze/client';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useBooking } from '@/lib/booking';
import { Badge, Body, Button, Card, Hero, Page, Steps, UI } from '@/lib/ui';

/**
 * Step 3: suggested solutions, one at a time, for the issues the customer ticked.
 * "Did this solve the problem?" Yes → no technician needed (nothing is charged). No → next suggestion, then book.
 */
export default function Fixes() {
  const b = useBooking();
  const list = useMemo(
    () => b.issues.filter((i) => b.issueIds.includes(i.id)).flatMap((i) => i.solutions.map((s) => ({ ...s, issue: i.name }))),
    [b.issues, b.issueIds],
  );
  const [index, setIndex] = useState(0);
  const fix = list[index];

  function no() {
    if (index + 1 < list.length) setIndex(index + 1);
    else router.replace('/book/details');
  }

  if (!fix) {
    return (
      <Page header footer={<Button label={t('Next')} onPress={() => router.replace('/book/details')} />}>
        <Body muted>{t('No suggestions for this one. A technician will take care of it.')}</Body>
      </Page>
    );
  }

  return (
    <Page
      header
      footer={
        <>
          <Text style={{ textAlign: 'center', fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('Did this solve the problem?')}</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Button label={t('Yes')} variant="green" icon="checkmark" onPress={() => router.replace('/book/solved')} /></View>
            <View style={{ flex: 1 }}><Button label={t('No')} variant="secondary" icon="close" onPress={no} /></View>
          </View>
          <Button label={t('Skip and book a technician')} variant="ghost" onPress={() => router.replace('/book/details')} />
        </>
      }
    >
      <Steps current={2} total={5} label={t('Step {n} of {total}', { n: 3, total: 5 })} />
      <Hero icon="bulb-outline" title={t('Try this first')} subtitle={t('Many problems are fixed in a few minutes, free.')} />
      <Card>
        <Badge label={fix.issue} tone="green" />
        <Text style={{ fontSize: 18, fontWeight: '800', color: UI.ink }}>{fix.title}</Text>
        <Body>{fix.steps}</Body>
      </Card>
      {list.length > 1 && <Body muted center>{t('Suggestion {n} of {total}', { n: index + 1, total: list.length })}</Body>}
    </Page>
  );
}
