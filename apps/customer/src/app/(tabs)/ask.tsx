import type { TriageSuggestion } from '@eze/client';
import { t } from '@eze/client';
import { router } from 'expo-router';
import { Alert } from 'react-native';
import { AiHelper } from '@/lib/AiHelper';
import { booking, useBooking } from '@/lib/booking';
import { Body, Hero, Page } from '@/lib/ui';

/** Ask Eze: describe the problem in your own words, get safe quick tips and the right service. */
export default function AskEze() {
  const { where, catalog } = useBooking();

  // The AI helper suggested a service: start the request with it and go straight to "What's going on?".
  function bookFromAi(s: TriageSuggestion | null, description: string) {
    const cat = s?.service ? catalog?.categories.find((c) => c.services.some((x) => x.id === s.service!.id)) : null;
    const svc = cat?.services.find((x) => x.id === s!.service!.id);
    if (!cat || !svc) {
      booking.set({ notes: description, aiShown: !!s });
      router.navigate('/');
      return Alert.alert(t('Choose a service'), t('Pick the kind of help you need below.'));
    }
    booking.start(svc, cat, {
      notes: description,
      aiShown: true,
      aiSummary: s?.summary,
      mode: s?.delivery_mode && svc.deliveryModes.includes(s.delivery_mode) ? s.delivery_mode : svc.deliveryModes.includes('onsite') ? 'onsite' : 'remote',
    });
    // The AI already gave quick tips, so skip the suggested-fixes step.
    router.push({ pathname: '/book/issues', params: { skipFixes: '1' } });
  }

  return (
    <Page tab header>
      <Hero icon="sparkles" tone="green" title={t('Not sure what you need?')} subtitle={t('Tell us what is wrong and get simple fixes to try before you book.')} />
      {catalog?.market ? (
        <AiHelper where={where} onBook={bookFromAi} />
      ) : (
        <Body muted center>
          {catalog ? t("Eze Tech isn't available in {city} yet.", { city: where?.city ?? t('this area') }) : t('Finding your location…')}
        </Body>
      )}
    </Page>
  );
}
