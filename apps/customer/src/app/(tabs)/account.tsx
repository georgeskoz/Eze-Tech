import type { SavedAddress } from '@eze/client';
import { BRAND, t } from '@eze/client';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { LanguagePicker } from '@/lib/i18n';
import { unregisterPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { Body, Button, Field, Screen, Title } from '@/lib/ui';

/** My account: name, saved addresses (Home, Office...), sign out and delete account. */
export default function Account() {
  const [name, setName] = useState('');
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [label, setLabel] = useState('');
  const [addressText, setAddressText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [me, list] = await Promise.all([api.me.get(), api.me.addresses()]);
    setName(me.full_name ?? '');
    setAddresses(list);
  }, []);
  useEffect(() => {
    load().catch((e) => Alert.alert(t('My account'), e.message));
  }, [load]);

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      Alert.alert(t('Something went wrong'), (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const saveName = () => run('name', async () => {
    await api.me.update({ fullName: name.trim() });
    Alert.alert(t('Saved'), t('Your name was updated.'));
  });

  // The phone finds the address on the map (no extra service needed); the customer keeps the apartment/buzzer details.
  const addAddress = () => run('add', async () => {
    const text = addressText.trim();
    if (text.length < 5) throw new Error(t('Please type the full address.'));
    const [hit] = await Location.geocodeAsync(text).catch(() => []);
    if (!hit) throw new Error(t("We couldn't find that address. Check the street and city."));
    await api.me.addAddress({ label: label.trim() || undefined, addressText: text, lat: hit.latitude, lng: hit.longitude });
    setLabel('');
    setAddressText('');
    await load();
  });

  function confirmDelete() {
    Alert.alert(
      t('Delete your account?'),
      t('Your name, email, phone and saved addresses are erased and you are signed out. Past invoices are kept without your name because tax law requires it. This cannot be undone.'),
      [
        { text: t('Keep my account'), style: 'cancel' },
        {
          text: t('Delete'),
          style: 'destructive',
          onPress: () => void run('delete', async () => {
            await unregisterPush();
            await api.me.deleteAccount();
            await supabase.auth.signOut();
          }),
        },
      ],
    );
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 40 }}>
        <Title>{t('My account')}</Title>
        <Body muted>{t('Your name')}</Body>
        <Field value={name} onChangeText={setName} placeholder={t('Full name')} autoComplete="name" />
        <Button label={t('Save name')} onPress={saveName} busy={busy === 'name'} />

        <Title>{t('Saved addresses')}</Title>
        {addresses.length === 0 && <Body muted>{t('Save your home or office to book faster.')}</Body>}
        {addresses.map((a) => (
          <View key={a.id} style={{ backgroundColor: BRAND.surface, borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '600' }}>{a.label ?? t('Address')}</Text>
              <Body muted>{a.address_text}</Body>
            </View>
            <Pressable accessibilityRole="button" onPress={() => void run(a.id, async () => { await api.me.removeAddress(a.id); await load(); })}>
              <Text style={{ color: BRAND.danger }}>{t('Remove')}</Text>
            </Pressable>
          </View>
        ))}
        <Field value={label} onChangeText={setLabel} placeholder={t('Name (Home, Office…)')} maxLength={40} />
        <Field value={addressText} onChangeText={setAddressText} placeholder={t('Street, city, apartment or buzzer')} autoComplete="street-address" />
        <Button label={t('Save address')} variant="secondary" onPress={addAddress} busy={busy === 'add'} />

        <Title>{t('Business account')}</Title>
        <Body muted>{t('Book for your company and get invoices in its name.')}</Body>
        <Button label={t('Business account')} variant="secondary" icon="business-outline" onPress={() => router.push('/business')} />

        <Button label={t('Contact us')} variant="secondary" icon="mail-outline" onPress={() => router.push('/contact')} />

        <Title>{t('Language')}</Title>
        <LanguagePicker />
        <Title>{t('Account')}</Title>
        <Button label={t('Sign out')} variant="secondary" onPress={() => void unregisterPush().then(() => supabase.auth.signOut())} />
        <Button label={t('Delete my account')} variant="danger" onPress={confirmDelete} busy={busy === 'delete'} />
      </ScrollView>
    </Screen>
  );
}
