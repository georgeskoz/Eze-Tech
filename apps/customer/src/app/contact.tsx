import { t } from '@eze/client';
import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Hero, Page, TopBar } from '@/lib/ui';

/** Contact us (old "Contact"): email Eze-Tech. The address is set by the admin (contact@ezetech.tech for now). */
export default function Contact() {
  const [support, setSupport] = useState<{ email: string | null; phone: string | null } | null>(null);
  useEffect(() => {
    api.support().then(setSupport).catch(() => setSupport({ email: null, phone: null }));
  }, []);
  const email = support?.email ?? 'contact@ezetech.tech';
  return (
    <Page top={<TopBar title={t('Contact us')} />}>
      <Hero icon="mail-open-outline" title={t('We are here to help')} subtitle={t('Questions about a job, a payment or your account? Write to us and we will answer as soon as we can.')} />
      <Button label={email} icon="mail-outline" onPress={() => void Linking.openURL(`mailto:${email}?subject=${encodeURIComponent('Eze Tech')}`)} />
      {support?.phone ? <Button label={support.phone} variant="secondary" icon="call-outline" onPress={() => void Linking.openURL(`tel:${support.phone}`)} /> : null}
      <Body muted center>{t('For a problem with a job in progress, message your technician from the job first.')}</Body>
    </Page>
  );
}
