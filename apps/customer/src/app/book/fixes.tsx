import { t } from '@eze/client';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { booking, trail, useBooking } from '@/lib/booking';
import { Badge, Body, Button, Card, Icon, Page, Sheet, StepCard, TopBar, UI } from '@/lib/ui';

/** "1. Unplug it.\n2. Wait." -> one entry per line, without the typed number (the screen draws its own). */
const lines = (steps: string) => steps.split('\n').map((s) => s.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean);

/**
 * Step 3: suggested solutions, issue by issue. "Did this solve the problem?"
 * Yes → that issue is solved: on to the next one, or home when nothing is left (nothing booked, nothing charged).
 * No → the next suggestion, then the next issue, then book for whatever is still open.
 */
export default function Fixes() {
  const b = useBooking();
  // Fixed when the screen opens, so solving an issue doesn't shift the list under the customer.
  const [issues] = useState(() => b.issues.filter((i) => b.issueIds.includes(i.id) && i.solutions.length > 0));
  const [at, setAt] = useState({ issue: 0, fix: 0 });
  const [solved, setSolved] = useState<string[]>([]);
  const [sheet, setSheet] = useState(false);
  const issue = issues[at.issue];
  const fix = issue?.solutions[at.fix];
  const hasNext = at.issue + 1 < issues.length;
  const stillOpen = b.issueIds.some((id) => !solved.includes(id)) || b.otherIssue.trim().length > 0;

  /** Book a technician for the issues that are still open. */
  function book(done = solved) {
    setSheet(false);
    booking.set({ issueIds: b.issueIds.filter((id) => !done.includes(id)) });
    router.replace('/book/details');
  }
  function yes() {
    if (issue) setSolved([...solved, issue.id]);
    setSheet(true);
  }
  function no() {
    if (issue && at.fix + 1 < issue.solutions.length) setAt({ ...at, fix: at.fix + 1 });
    else if (hasNext) setAt({ issue: at.issue + 1, fix: 0 });
    else book();
  }
  function afterSolved() {
    if (hasNext) {
      setSheet(false);
      setAt({ issue: at.issue + 1, fix: 0 });
    } else if (stillOpen) book();
    else {
      setSheet(false);
      booking.set({ category: null, service: null, issueIds: [], otherIssue: '', notes: '' });
      router.dismissTo('/');
    }
  }

  const top = <TopBar title={t('Suggested solutions')} subtitle={trail(b)} />;
  if (!issue || !fix) {
    return (
      <Page top={top} footer={<Button label={t('Continue')} onPress={() => book()} />}>
        <Body muted>{t('No suggestions for this one. A technician will take care of it.')}</Body>
      </Page>
    );
  }

  return (
    <Page top={top} footer={<Button label={t('Skip and book a technician')} variant="ghost" onPress={() => book()} />}>
      <StepCard step={3} tags={[b.category?.name, b.service?.name]} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
          <Text style={{ flex: 1, fontSize: 18, fontWeight: '800', color: UI.ink }}>{issue.name}</Text>
          {issues.length > 1 && <Badge label={t('Issue {n} of {total}', { n: at.issue + 1, total: issues.length })} />}
        </View>
        <Body muted>{t('Follow these steps to try to solve the problem.')}</Body>
        <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{fix.title}</Text>
        {lines(fix.steps).map((s, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 14, paddingVertical: 4 }}>
            <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: UI.mint, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontWeight: '800', color: UI.forest }}>{i + 1}</Text>
            </View>
            <View style={{ flex: 1, paddingTop: 3 }}><Body>{s}</Body></View>
          </View>
        ))}
        {issue.solutions.length > 1 && <Body muted>{t('Suggestion {n} of {total}', { n: at.fix + 1, total: issue.solutions.length })}</Body>}
      </Card>
      <Card>
        <Text style={{ textAlign: 'center', fontSize: 18, fontWeight: '800', color: UI.ink }}>{t('Did this solve the problem?')}</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Button label={t('Yes, thanks')} onPress={yes} /></View>
          <View style={{ flex: 1 }}><Button label={t('No')} variant="secondary" onPress={no} /></View>
        </View>
      </Card>

      <Sheet open={sheet} onClose={afterSolved}>
        <View style={{ alignSelf: 'center', width: 72, height: 72, borderRadius: 36, backgroundColor: UI.green, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="checkmark" size={38} color="#fff" />
        </View>
        <Text style={{ fontSize: 26, fontWeight: '800', textAlign: 'center', color: UI.ink }}>{t('Issue solved!')}</Text>
        <Body muted center>
          {hasNext
            ? t("Nice work. Let's look at your next issue.")
            : stillOpen
              ? t("Nice work. Let's book a technician for what is left.")
              : t('Nothing was booked and nothing was charged. If the problem comes back, we are here.')}
        </Body>
        <Button label={hasNext ? t('Go to next issue') : stillOpen ? t('Continue') : t('Back to home')} onPress={afterSolved} />
      </Sheet>
    </Page>
  );
}
