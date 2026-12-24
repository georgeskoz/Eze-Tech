import type { SavedAddress } from '@eze/client';
import { t } from '@eze/client';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { findAddress, placeAt, type Spot } from '@/lib/geo';
import { draft, type Side, useDraft } from '@/lib/sendPackage';
import { api } from '@/lib/supabase';
import { TileMap } from '@/lib/TileMap';
import { Body, Button, Chip, Icon, placeIcon, TopBar, UI, useKeyboardSpace } from '@/lib/ui';
import { useWhereAmI } from '@/lib/useWhereAmI';

/** Choose the exact spot: search an address, or drag the map under the pin. */
export default function SendSpot() {
  const { side = 'pickup' } = useLocalSearchParams<{ side: Side }>();
  const d = useDraft();
  const { where } = useWhereAmI();
  const [spot, setSpot] = useState<Spot | null>(d[side].spot);
  const [text, setText] = useState(d[side].address);
  /** Typed but not looked up yet: the pin doesn't match the text. */
  const [typed, setTyped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedAddress[]>([]);
  const lookup = useRef(0);
  const { box, space, onLayout } = useKeyboardSpace();

  useEffect(() => {
    api.me.addresses().then(setSaved).catch(() => {});
  }, []);
  // Start the map near the customer until there is an address.
  const start = spot ?? d[side === 'pickup' ? 'dropoff' : 'pickup'].spot ?? where;

  /** The pin moved: show the address under it (only the last move counts). */
  async function moved(lat: number, lng: number) {
    const n = ++lookup.current;
    setSpot({ lat, lng, countryCode: spot?.countryCode ?? where?.countryCode, regionCode: spot?.regionCode ?? where?.regionCode });
    const p = await placeAt(lat, lng);
    if (n !== lookup.current) return;
    setSpot({ lat, lng, countryCode: p.countryCode ?? where?.countryCode, regionCode: p.regionCode });
    if (p.address) setText(p.address);
    setTyped(false);
  }
  async function search(): Promise<Spot | null> {
    const q = text.trim();
    if (q.length < 3) return null;
    lookup.current++;
    setBusy(true);
    try {
      const hit = await findAddress(q);
      if (!hit) {
        Alert.alert(t("We couldn't find that address"), t('Check the spelling, or drag the map to the right place.'));
        return null;
      }
      setSpot(hit);
      setText(hit.address);
      setTyped(false);
      return hit;
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    // Text that was typed but not searched must not be saved with the old pin.
    if (typed) return void search();
    if (!spot) return;
    draft.setSide(side, { spot, address: text.trim() });
    router.replace({ pathname: '/send/contact', params: { side } });
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: UI.background }} edges={['top', 'bottom']}>
      <View ref={box} onLayout={onLayout} style={{ flex: 1, paddingBottom: space }}>
        <TopBar title={side === 'pickup' ? t('Set the pickup spot') : t('Set the drop-off spot')} subtitle={t('Drag the map to put the pin on the door')} />
        <View style={{ paddingHorizontal: 22, paddingBottom: 12, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: UI.surface, borderWidth: 1, borderColor: UI.line, borderRadius: 16, paddingLeft: 14, paddingRight: 6 }}>
            <Icon name="search" size={20} color={UI.muted} />
            <TextInput
              value={text}
              onChangeText={(v) => {
                setText(v);
                setTyped(true);
              }}
              onSubmitEditing={() => void search()}
              returnKeyType="search"
              placeholder={t('Street address and city')}
              placeholderTextColor={UI.muted}
              accessibilityLabel={t('Street address and city')}
              autoComplete="street-address"
              style={{ flex: 1, minHeight: 52, fontSize: 16, color: UI.ink }}
            />
            {busy ? <ActivityIndicator color={UI.green} style={{ marginRight: 12 }} /> : typed && text.trim() ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('Search')} onPress={() => void search()} style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: UI.forest, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="arrow-forward" color="#fff" />
              </Pressable>
            ) : null}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
            {where ? <Chip icon="navigate-outline" label={t('Where I am')} onPress={() => void moved(where.lat, where.lng)} /> : null}
            {saved.map((a) => (
              <Chip key={a.id} icon={placeIcon(a.label)} label={a.label ?? a.address_text} onPress={() => void moved(a.lat, a.lng).then(() => { setText(a.address_text); setTyped(false); })} />
            ))}
          </ScrollView>
        </View>
        {start ? (
          <TileMap center={start} onMove={(p) => void moved(p.lat, p.lng)} style={{ flex: 1 }} />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 22 }}>
            <Body muted center>{t('Search an address to see the map.')}</Body>
          </View>
        )}
        <View style={{ padding: 22, paddingTop: 14, gap: 10, backgroundColor: UI.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, marginTop: -24 }}>
          <Button
            label={typed ? t('Find this address') : side === 'pickup' ? t('Confirm pickup spot') : t('Confirm drop-off spot')}
            busy={busy}
            disabled={typed ? text.trim().length < 3 : !spot || text.trim().length < 3}
            onPress={() => void confirm()}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}
