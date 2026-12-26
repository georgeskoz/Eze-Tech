import type { MyProfile } from '@eze/client';
import { t } from '@eze/client';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { booking, useBooking } from '@/lib/booking';
import { categoryIcon } from '@/lib/categoryIcons';
import { registerForPush } from '@/lib/push';
import { SideMenu } from '@/lib/SideMenu';
import { api } from '@/lib/supabase';
import { Avatar, Body, Button, Card, Field, Icon, SectionLabel, Steps, UI } from '@/lib/ui';
import { useTermsGate } from '@/lib/useTermsGate';
import { useWhereAmI } from '@/lib/useWhereAmI';

/**
 * Home, from Georges' 2026 screens ("05 Home"): green header with the menu, your initials and "What needs fixing?",
 * then step 1 of the request, a tile for each kind of help. The header also shows the city you are in now.
 * Tapping a tile starts the step-by-step request: service → what's going on → suggested fixes → address → review → technician.
 */
export default function Home() {
  useTermsGate();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { where, error: whereError, refresh: refreshWhere, findAddress } = useWhereAmI();
  const { catalog, category } = useBooking();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [me, setMe] = useState<MyProfile | null>(null);
  const [address, setAddress] = useState('');
  const [finding, setFinding] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    registerForPush().catch(() => {});
  }, []);

  // The name can change on the Account tab, so read it again each time Home is shown.
  useFocusEffect(
    useCallback(() => {
      api.me.get().then(setMe).catch(() => {});
    }, []),
  );

  // Prices and services follow the customer: whatever city they are in right now.
  const loadCatalog = useCallback(() => {
    if (!where) return;
    booking.set({ where });
    setLoading(true);
    setFailed(false);
    api.catalog(where)
      .then((c) => booking.set({ catalog: c }))
      .catch((e) => {
        setFailed(true);
        Alert.alert(t('Could not load services'), e.message);
      })
      .finally(() => setLoading(false));
  }, [where]);
  useEffect(loadCatalog, [loadCatalog]);

  async function submitAddress() {
    if (address.trim().length < 5) return;
    setFinding(true);
    try {
      await findAddress(address.trim());
      booking.set({ addressText: '', placeId: null }); // the visit address starts from the new place
      setAddress('');
    } catch (e) {
      Alert.alert(t('Address'), (e as Error).message);
    } finally {
      setFinding(false);
    }
  }

  const cityLabel = where?.city ?? catalog?.market?.name ?? (whereError ? t('Choose a place') : t('Finding your location…'));
  const firstName = me?.full_name?.trim().split(/\s+/)[0];
  const categories = (catalog?.categories ?? []).filter((c) => c.services.length > 0);

  return (
    <View style={{ flex: 1, backgroundColor: UI.background }}>
      {focused ? <StatusBar style="light" /> : null}
      <View style={{ backgroundColor: UI.forest, borderBottomLeftRadius: 36, borderBottomRightRadius: 36, paddingTop: insets.top + 14, paddingHorizontal: 22, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Open menu')}
            onPress={() => setMenuOpen(true)}
            style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, backgroundColor: UI.forestLight, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
          >
            <Icon name="menu" size={24} color="#fff" />
          </Pressable>
          <Pressable
            onPress={refreshWhere}
            accessibilityRole="button"
            accessibilityLabel={`${t('Your current city')}: ${cityLabel}`}
            style={({ pressed }) => ({ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 99, backgroundColor: UI.forestLight, opacity: pressed ? 0.7 : 1 })}
          >
            <Icon name="location" size={16} color={UI.yellow} />
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, fontWeight: '700', color: '#fff' }}>{cityLabel}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('My account')} onPress={() => router.navigate('/account')}>
            <Avatar name={me?.full_name} size={48} />
          </Pressable>
        </View>
        <Text style={{ fontSize: 16, color: UI.onForest, marginTop: 20 }}>{firstName ? t('Hi {name}', { name: firstName }) : t('Hi')}</Text>
        <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 30, fontWeight: '800', color: '#fff', letterSpacing: -0.5 }}>{t('What needs fixing?')}</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: 22, gap: 14, paddingBottom: 40 }}>
        {/* Sharing the location is a choice: a saved or typed address works too. */}
        {whereError && (!where || where.typed) ? (
          <Card>
            <Body>{where?.street ? t('Your location is off. Showing services near {address}.', { address: where.street }) : t('Share your location, or type an address to see services and prices there.')}</Body>
            <Field value={address} onChangeText={setAddress} placeholder={t('Street and city')} autoComplete="street-address" onSubmitEditing={() => void submitAddress()} />
            <Button label={t('Use this address')} variant="secondary" busy={finding} disabled={address.trim().length < 5} onPress={() => void submitAddress()} />
          </Card>
        ) : null}

        {catalog && !catalog.market ? (
          <Card tone="yellow">
            <Body>{t("Eze Tech isn't available in {city} yet.", { city: where?.city ?? t('this area') })}</Body>
          </Card>
        ) : null}

        {failed && !catalog ? <Button label={t('Try again')} icon="refresh" variant="secondary" onPress={loadCatalog} /> : null}
        {!catalog && !failed && (loading || !whereError) ? <ActivityIndicator color={UI.green} style={{ marginTop: 40 }} /> : null}

        {categories.length > 0 ? (
          <>
            <Card>
              <Steps current={0} total={5} label={t('Step {n} of {total}', { n: 1, total: 5 })} tags={[t('Pick a category')]} />
            </Card>
            <SectionLabel>{t('Categories')}</SectionLabel>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {categories.map((c) => {
                const selected = category?.id === c.id;
                return (
                  <Pressable
                    key={c.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      booking.set({ category: c });
                      router.push({ pathname: '/book/services', params: { categoryId: c.id } });
                    }}
                    style={({ pressed }) => ({
                      width: '47%', flexGrow: 1, backgroundColor: UI.surface, borderRadius: 20, borderWidth: 2, borderColor: selected ? UI.forest : UI.line,
                      padding: 15, gap: 12, minHeight: 116, opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: selected ? UI.yellow : UI.mint, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={categoryIcon(c.slug)} size={24} color={selected ? UI.ink : UI.forest} />
                    </View>
                    <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{c.name}</Text>
                  </Pressable>
                );
              })}
              {/* Keeps the last tile half-width when there is an odd number. */}
              {categories.length % 2 ? <View style={{ width: '47%', flexGrow: 1 }} /> : null}
            </View>
          </>
        ) : null}
      </ScrollView>

      <SideMenu open={menuOpen} onClose={() => setMenuOpen(false)} me={me} />
    </View>
  );
}
