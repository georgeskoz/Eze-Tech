import type { MyProfile, SavedAddress } from '@eze/client';
import { t } from '@eze/client';
import * as Location from 'expo-location';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LanguagePicker } from '@/lib/i18n';
import { unregisterPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { Avatar, Body, Button, Card, Field, Icon, ListRow, Page, placeIcon, SectionLabel, UI } from '@/lib/ui';

/** My account: name, saved addresses (Home, Office...), sign out and delete account. */
export default function Account() {
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const [me, setMe] = useState<MyProfile | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [label, setLabel] = useState('');
  const [addressText, setAddressText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [me, list] = await Promise.all([api.me.get(), api.me.addresses()]);
    setMe(me);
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
    setEditing(false);
    await load();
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
    setAdding(false);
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

  function confirmRemove(a: SavedAddress) {
    Alert.alert(a.label ?? t('Address'), a.address_text, [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Remove'), style: 'destructive', onPress: () => void run(a.id, async () => { await api.me.removeAddress(a.id); await load(); }) },
    ]);
  }

  return (
    <Page
      tab
      header
      top={
        <View style={{ backgroundColor: UI.forest, borderBottomLeftRadius: 36, borderBottomRightRadius: 36, paddingTop: insets.top + 18, paddingHorizontal: 22, paddingBottom: 24, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          {focused ? <StatusBar style="light" /> : null}
          <Avatar name={me?.full_name} size={66} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text accessibilityRole="header" numberOfLines={2} style={{ fontSize: 23, fontWeight: '800', color: '#fff' }}>{me?.full_name || t('My account')}</Text>
            {me?.phone || me?.email ? <Text numberOfLines={1} style={{ fontSize: 15, color: UI.onForest }}>{me.phone ?? me.email}</Text> : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Change your name')}
            onPress={() => setEditing(!editing)}
            style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, backgroundColor: UI.forestLight, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
          >
            <Icon name={editing ? 'close' : 'pencil-outline'} color="#fff" />
          </Pressable>
        </View>
      }
    >
      {editing && (
        <Card>
          <Field label={t('Your name')} value={name} onChangeText={setName} placeholder={t('Full name')} autoComplete="name" />
          <Button label={t('Save name')} onPress={saveName} busy={busy === 'name'} disabled={!name.trim()} />
        </Card>
      )}

      <Card style={{ paddingHorizontal: 0, overflow: 'hidden' }}>
        <View style={{ paddingHorizontal: 16 }}><SectionLabel>{t('Saved places')}</SectionLabel></View>
        {addresses.length === 0 && <View style={{ paddingHorizontal: 16 }}><Body muted>{t('Save your home or office to book faster.')}</Body></View>}
        {addresses.map((a) => (
          <ListRow
            key={a.id}
            icon={placeIcon(a.label)}
            title={a.label ?? t('Address')}
            subtitle={a.address_text}
            right={
              <Pressable accessibilityRole="button" accessibilityLabel={`${t('Remove')} ${a.label ?? a.address_text}`} onPress={() => confirmRemove(a)} hitSlop={12}>
                <Icon name="trash-outline" size={20} color={UI.muted} />
              </Pressable>
            }
          />
        ))}
        {adding ? (
          <View style={{ paddingHorizontal: 16, gap: 10 }}>
            <Field value={label} onChangeText={setLabel} placeholder={t('Name (Home, Office…)')} maxLength={40} />
            <Field value={addressText} onChangeText={setAddressText} placeholder={t('Street, city, apartment or buzzer')} autoComplete="street-address" />
            <Button label={t('Save address')} onPress={addAddress} busy={busy === 'add'} />
            <Button label={t('Cancel')} variant="ghost" onPress={() => setAdding(false)} />
          </View>
        ) : (
          <ListRow icon="add" title={t('Add a place')} onPress={() => setAdding(true)} />
        )}
      </Card>

      <Card style={{ paddingHorizontal: 0, overflow: 'hidden' }}>
        <View style={{ paddingHorizontal: 16 }}><SectionLabel>{t('Business and help')}</SectionLabel></View>
        <ListRow icon="business-outline" title={t('Business account')} subtitle={t('Invoices go to your company')} onPress={() => router.push('/business')} />
        <ListRow icon="mail-outline" title={t('Contact us')} onPress={() => router.push('/contact')} />
      </Card>

      <Card>
        <SectionLabel>{t('Language')}</SectionLabel>
        <LanguagePicker />
      </Card>

      <Button label={t('Sign out')} icon="log-out-outline" variant="secondary" onPress={() => void unregisterPush().then(() => supabase.auth.signOut())} />
      <Button label={t('Delete my account')} variant="danger" onPress={confirmDelete} busy={busy === 'delete'} />
    </Page>
  );
}
