import { t } from '@eze/client';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Hero, Page } from '@/lib/ui';

/** Contact us (old "Contact"): email Eze-Tech. The address is set by the admin (contact@ezetech.tech for now). */
export default function Contact() {
  const [support, setSupport] = useState<{ email: string | null; phone: string | null } | null>(null);
  useEffect(() => {
    api.support().then(setSupport).catch(() => setSupport({ email: null, phone: null }));
  }, []);
  const email = support?.email ?? 'contact@ezetech.tech';
  return (
    <Page header>
      <Stack.Screen options={{ title: t('Contact us') }} />
      <Hero icon="mail-open-outline" title={t('We are here to help')} subtitle={t('Questions about a job, your pay or your account? Write to us and we will answer as soon as we can.')} />
      <Button label={email} icon="mail-outline" onPress={() => void Linking.openURL(`mailto:${email}?subject=${encodeURIComponent('Eze Tech Pro')}`)} />
      {support?.phone ? <Button label={support.phone} variant="secondary" icon="call-outline" onPress={() => void Linking.openURL(`tel:${support.phone}`)} /> : null}
      <Body muted center>{t('For a problem with a job in progress, message the customer from the job first.')}</Body>
    </Page>
  );
}
