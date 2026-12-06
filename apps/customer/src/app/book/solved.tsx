import { t } from '@eze/client';
import { router } from 'expo-router';
import { booking } from '@/lib/booking';
import { Button, Hero, Page } from '@/lib/ui';

/** The customer fixed it themselves: nothing booked, nothing charged. */
export default function Solved() {
  const home = () => {
    const { where, catalog } = booking.get();
    booking.set({ category: null, service: null, issueIds: [], otherIssue: '', notes: '', where, catalog });
    router.dismissTo('/');
  };
  return (
    <Page footer={<Button label={t('Back to home')} onPress={home} />}>
      <Hero icon="happy-outline" tone="green" title={t("Great, glad it's sorted!")} subtitle={t('Nothing was booked and nothing was charged. If the problem comes back, we are here.')} />
    </Page>
  );
}
