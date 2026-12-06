import { formatPrice, t } from '@eze/client';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { booking, useBooking } from '@/lib/booking';
import { Body, Button, Choice, Page, Steps, Title } from '@/lib/ui';

/** Step 1: which service, each with its flat price (like "Reinstall Windows · $99"). */
export default function Services() {
  const { category, service: current } = useBooking();
  const [picked, setPicked] = useState<string | null>(current?.id ?? null);
  const services = category?.services ?? [];
  const service = services.find((s) => s.id === picked) ?? null;

  function next() {
    if (!service) return;
    booking.start(service, category, { notes: booking.get().notes, aiShown: booking.get().aiShown });
    router.push('/book/issues');
  }

  return (
    <Page header footer={<Button label={t('Next')} icon="arrow-forward" disabled={!service} onPress={next} />}>
      <Stack.Screen options={{ title: category?.name ?? t('Choose a service') }} />
      <Steps current={0} total={5} label={t('Step {n} of {total}', { n: 1, total: 5 })} />
      <Title>{t('Choose a service')}</Title>
      <Body muted>{t('Flat price, however long it takes. Sales tax is added at checkout.')}</Body>
      {services.map((s) => (
        <Choice
          key={s.id}
          label={s.name}
          detail={[s.description, s.deliveryModes.includes('remote') ? (s.deliveryModes.includes('onsite') ? t('On site or remote') : t('Remote only')) : t('On site')].filter(Boolean).join(' · ')}
          right={formatPrice(s.priceCents, s.currency)}
          selected={picked === s.id}
          onPress={() => setPicked(s.id)}
        />
      ))}
      {services.length === 0 && <Body muted>{t('No services here yet.')}</Body>}
    </Page>
  );
}
