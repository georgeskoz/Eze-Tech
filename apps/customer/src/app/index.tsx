import type { Catalog, Category, Organization, SavedAddress, Service, TriageSuggestion } from '@eze/client';
import { BRAND, formatPrice, t } from '@eze/client';
import type { DeliveryMode } from '@eze/shared';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { AiHelper } from '@/lib/AiHelper';
import { holdCard } from '@/lib/pay';
import { registerForPush } from '@/lib/push';
import { api } from '@/lib/supabase';
import { Body, Button, Field, Screen, Title } from '@/lib/ui';
import { useTermsGate } from '@/lib/useTermsGate';
import { useWhereAmI } from '@/lib/useWhereAmI';

/**
 * Phase 1 home: pick a category and a fixed-price service, choose on-site or remote help, and request it.
 * Payment is by card in the app only: the total is held on the card before the request goes out (lib/pay.ts).
 * The AI helper (top) suggests safe quick fixes and the right service first. TODO: saved addresses, photos.
 */
export default function Home() {
  useTermsGate();
  const { where, error: whereError, refresh: refreshWhere } = useWhereAmI();
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [forOrg, setForOrg] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [category, setCategory] = useState<Category | null>(null);
  const [service, setService] = useState<Service | null>(null);
  const [mode, setMode] = useState<DeliveryMode>('onsite');
  const [details, setDetails] = useState('');
  const [autoMatch, setAutoMatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<TriageSuggestion | null>(null);
  const [saved, setSaved] = useState<SavedAddress[]>([]);
  /** null = where I am now; otherwise a saved address id. */
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [addressText, setAddressText] = useState('');

  useEffect(() => {
    api.organizations.mine().then((o) => setOrgs(o.filter((x) => x.can_request))).catch(() => {});
    registerForPush().catch(() => {});
  }, []);
  // Saved addresses can change on the account screen, so reload them whenever home comes back into view.
  useFocusEffect(
    useCallback(() => {
      api.me.addresses().then((list) => {
        setSaved(list);
        setPlaceId((cur) => (cur && !list.some((a) => a.id === cur) ? null : cur));
      }).catch(() => {});
    }, []),
  );

  // Prefill the on-site address with the street the phone reports; the customer adds the apartment or buzzer.
  useEffect(() => {
    if (placeId === null && where?.street && !addressText) setAddressText(where.street);
  }, [where, placeId, addressText]);

  // Prices and services follow the customer: whatever city they are in right now.
  useEffect(() => {
    if (!where) return;
    setCategory(null);
    setService(null);
    api.catalog(where).then(setCatalog).catch((e) => Alert.alert(t('Could not load services'), e.message));
  }, [where]);

  const cityLabel = where?.city ?? catalog?.market?.name ?? t('Finding your location…');

  function chooseService(s: Service) {
    setService(s);
    setMode(s.deliveryModes.includes('onsite') ? 'onsite' : 'remote');
  }

  // The AI helper picked a service: select it with its suggested on-site/remote choice and keep the description.
  function bookFromAi(s: TriageSuggestion | null, description: string) {
    setAi(s);
    setDetails(description);
    const cat = s?.service ? catalog?.categories.find((c) => c.services.some((x) => x.id === s.service!.id)) : null;
    if (!cat || !s?.service) return;
    const svc = cat.services.find((x) => x.id === s.service!.id)!;
    setCategory(cat);
    setService(svc);
    setMode(s.delivery_mode && svc.deliveryModes.includes(s.delivery_mode) ? s.delivery_mode : svc.deliveryModes.includes('onsite') ? 'onsite' : 'remote');
  }

  async function request() {
    if (!service || !where) return;
    const place = placeId ? saved.find((a) => a.id === placeId) : null;
    if (mode === 'onsite' && !place && addressText.trim().length < 5) {
      return Alert.alert(t('Where should the technician go?'), t('Please type your address, with the apartment or buzzer number.'));
    }
    setBusy(true);
    try {
      const job = await api.jobs.create({
        serviceId: service.id,
        deliveryMode: mode,
        description: details || undefined,
        matchMode: autoMatch ? 'auto' : 'customer_pick',
        lat: mode === 'onsite' && place ? place.lat : where.lat,
        lng: mode === 'onsite' && place ? place.lng : where.lng,
        addressText: mode === 'onsite' ? (place ? place.address_text : addressText.trim()) : undefined,
        countryCode: where.countryCode,
        regionCode: where.regionCode,
        organizationId: forOrg ?? undefined,
        aiSummary: ai && ai.service?.id === service.id ? ai.summary : undefined,
        aiSelfHelpShown: !!ai,
      });
      // Card only: hold the total on the card first. Charged only when the customer confirms the job is done.
      const held = await holdCard(job.id).catch(async (e) => {
        await api.jobs.cancel(job.id, 'Card not added').catch(() => {});
        throw e;
      });
      if (!held) {
        await api.jobs.cancel(job.id, 'Card not added').catch(() => {});
        return;
      }
      await api.jobs.submit(job.id);
      router.push({ pathname: '/job/[id]', params: { id: job.id } });
    } catch (e) {
      Alert.alert(t('Could not send request'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const chip = (active: boolean) => ({
    paddingVertical: 10, paddingHorizontal: 14, borderRadius: 99, borderWidth: 1, borderColor: active ? BRAND.green : '#E5E5E0',
    backgroundColor: active ? '#EEF5EC' : BRAND.surface,
  });

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Eze Tech' }} />
      <ScrollView contentContainerStyle={{ gap: 14 }}>
        <Pressable onPress={refreshWhere} accessibilityLabel={t('Your current city')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: BRAND.green }}>📍 {cityLabel}</Text>
          {where?.region ? <Text style={{ color: BRAND.muted }}>{where.region}</Text> : null}
        </Pressable>
        {whereError ? <Body muted>{whereError}</Body> : null}
        {catalog?.market && <AiHelper where={where} onBook={bookFromAi} />}
        <Title>{t('Or pick a service')}</Title>
        {catalog && !catalog.market && (
          <Body muted>{t("Eze Tech isn't available in {city} yet.", { city: where?.city ?? t('this area') })}</Body>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(catalog?.categories ?? []).map((c) => (
            <Pressable key={c.id} onPress={() => { setCategory(c); setService(null); }} style={chip(category?.id === c.id)}>
              <Text>{c.name}</Text>
            </Pressable>
          ))}
        </View>

        {category?.services.map((s) => (
          <Pressable key={s.id} onPress={() => chooseService(s)} style={{ backgroundColor: BRAND.surface, borderRadius: 14, padding: 14, gap: 4, borderWidth: 2, borderColor: service?.id === s.id ? BRAND.green : 'transparent' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 16, fontWeight: '600', flex: 1 }}>{s.name}</Text>
              <Text style={{ fontSize: 16, fontWeight: '700' }}>{formatPrice(s.priceCents, s.currency)}</Text>
            </View>
            {s.description ? <Body muted>{s.description}</Body> : null}
            <Body muted>{s.deliveryModes.includes('remote') ? (s.deliveryModes.includes('onsite') ? t('On site or remote') : t('Remote only')) : t('On site')} · {t('flat price, however long it takes')}</Body>
          </Pressable>
        ))}

        {service && (
          <>
            {service.deliveryModes.length > 1 && (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable onPress={() => setMode('onsite')} style={chip(mode === 'onsite')}><Text>{t('Come to me')}</Text></Pressable>
                <Pressable onPress={() => setMode('remote')} style={chip(mode === 'remote')}><Text>{t('Remote support')}</Text></Pressable>
              </View>
            )}
            {mode === 'onsite' && (
              <>
                <Body>{t('Where should the technician go?')}</Body>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Pressable onPress={() => setPlaceId(null)} style={chip(placeId === null)}><Text>{t('Here')}</Text></Pressable>
                  {saved.map((a) => (
                    <Pressable key={a.id} onPress={() => setPlaceId(a.id)} style={chip(placeId === a.id)}><Text>{a.label ?? a.address_text}</Text></Pressable>
                  ))}
                </View>
                {placeId === null ? (
                  <Field value={addressText} onChangeText={setAddressText} placeholder={t('Address, apartment or buzzer')} autoComplete="street-address" />
                ) : (
                  <Body muted>{saved.find((a) => a.id === placeId)?.address_text}</Body>
                )}
              </>
            )}
            <Field value={details} onChangeText={setDetails} placeholder={t('Anything the technician should know')} multiline style={{ minHeight: 80 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <View style={{ flex: 1 }}><Body>{t('Match me with the best technician automatically')}</Body></View>
              <Switch value={autoMatch} onValueChange={setAutoMatch} />
            </View>
            {orgs.length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Pressable onPress={() => setForOrg(null)} style={chip(forOrg === null)}><Text>{t('For me')}</Text></Pressable>
                {orgs.map((o) => (
                  <Pressable key={o.id} onPress={() => setForOrg(o.id)} style={chip(forOrg === o.id)}><Text>{t('For {name}', { name: o.legal_name })}</Text></Pressable>
                ))}
              </View>
            )}
            <Body muted>
              {t('You pay {price}{taxes} by card in the app when the job is done. Your invoice will be in the app. Never pay a technician in cash.', {
                price: formatPrice(service.priceCents, service.currency),
                taxes: catalog?.taxes.length ? ` + ${catalog.taxes.map((x) => x.name).join(' + ')}` : '',
              })}
            </Body>
            <Button label={autoMatch ? t('Find me a technician') : t('See available technicians')} onPress={request} busy={busy} />
          </>
        )}
        <Button label={t('Business account')} variant="secondary" onPress={() => router.push('/business')} />
        <Button label={t('My account')} variant="secondary" onPress={() => router.push('/account')} />
      </ScrollView>
    </Screen>
  );
}
