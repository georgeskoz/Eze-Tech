import { t } from '@eze/client';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { api } from '@/lib/supabase';
import { Button, Field, Hero, Page } from '@/lib/ui';

/** Asked once after the first sign-in, so technicians and invoices can use the customer's name. */
export default function YourName() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await api.me.update({ fullName: name.trim() });
      router.replace('/');
    } catch (e) {
      Alert.alert(t('Could not save'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page footer={<Button label={t('Continue')} onPress={save} busy={busy} disabled={name.trim().length < 2} />}>
      <Hero icon="hand-left-outline" title={t("What's your name?")} subtitle={t('Your technician sees it, and it goes on your invoices.')} />
      <Field label={t('Full name')} value={name} onChangeText={setName} autoComplete="name" textContentType="name" autoCapitalize="words" autoFocus onSubmitEditing={save} />
    </Page>
  );
}
