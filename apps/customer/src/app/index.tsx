import type { Catalog, Category, Organization, Service, TriageSuggestion } from '@eze/client';
import { BRAND, formatPrice } from '@eze/client';
import type { DeliveryMode } from '@eze/shared';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { AiHelper } from '@/lib/AiHelper';
import { registerForPush, unregisterPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { Body, Button, Field, Screen, Title } from '@/lib/ui';
import { useTermsGate } from '@/lib/useTermsGate';
import { useWhereAmI } from '@/lib/useWhereAmI';

/**
 * Phase 1 home: pick a category and a fixed-price service, choose on-site or remote help, and request it.
 * Payment is by card in the app only (Phase 3 adds the Stripe card step before the request goes out).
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

  useEffect(() => {
    api.organizations.mine().then((o) => setOrgs(o.filter((x) => x.can_request))).catch(() => {});
    registerForPush().catch(() => {});
  }, []);

  // Prices and services follow the customer: whatever city they are in right now.
  useEffect(() => {
    if (!where) return;
    setCategory(null);
    setService(null);
    api.catalog(where).then(setCatalog).catch((e) => Alert.alert('Could not load services', e.message));
  }, [where]);

  const cityLabel = where?.city ?? catalog?.market?.name ?? 'Finding your location…';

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
    setBusy(true);
    try {
      const job = await api.jobs.create({
        serviceId: service.id,
        deliveryMode: mode,
        description: details || undefined,
        matchMode: autoMatch ? 'auto' : 'customer_pick',
        lat: where.lat,
        lng: where.lng,
        countryCode: where.countryCode,
        regionCode: where.regionCode,
        organizationId: forOrg ?? undefined,
        aiSummary: ai && ai.service?.id === service.id ? ai.summary : undefined,
        aiSelfHelpShown: !!ai,
      });
      await api.jobs.submit(job.id);
      router.push({ pathname: '/job/[id]', params: { id: job.id } });
    } catch (e) {
      Alert.alert('Could not send request', (e as Error).message);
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
        <Pressable onPress={refreshWhere} accessibilityLabel="Your current city" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: BRAND.green }}>📍 {cityLabel}</Text>
          {where?.region ? <Text style={{ color: BRAND.muted }}>{where.region}</Text> : null}
        </Pressable>
        {whereError ? <Body muted>{whereError}</Body> : null}
        {catalog?.market && <AiHelper where={where} onBook={bookFromAi} />}
        <Title>Or pick a service</Title>
        {catalog && !catalog.market && (
          <Body muted>Eze Tech isn't available in {where?.city ?? 'this area'} yet.</Body>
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
            <Body muted>{s.deliveryModes.includes('remote') ? (s.deliveryModes.includes('onsite') ? 'On site or remote' : 'Remote only') : 'On site'} · flat price, however long it takes</Body>
          </Pressable>
        ))}

        {service && (
          <>
            {service.deliveryModes.length > 1 && (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable onPress={() => setMode('onsite')} style={chip(mode === 'onsite')}><Text>Come to me</Text></Pressable>
                <Pressable onPress={() => setMode('remote')} style={chip(mode === 'remote')}><Text>Remote support</Text></Pressable>
              </View>
            )}
            <Field value={details} onChangeText={setDetails} placeholder="Anything the technician should know" multiline style={{ minHeight: 80 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <View style={{ flex: 1 }}><Body>Match me with the best technician automatically</Body></View>
              <Switch value={autoMatch} onValueChange={setAutoMatch} />
            </View>
            {orgs.length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Pressable onPress={() => setForOrg(null)} style={chip(forOrg === null)}><Text>For me</Text></Pressable>
                {orgs.map((o) => (
                  <Pressable key={o.id} onPress={() => setForOrg(o.id)} style={chip(forOrg === o.id)}><Text>For {o.legal_name}</Text></Pressable>
                ))}
              </View>
            )}
            <Body muted>
              You pay {formatPrice(service.priceCents, service.currency)}
              {catalog?.taxes.length ? ` + ${catalog.taxes.map((t) => t.name).join(' + ')}` : ''} by card in the app when the job is done.
              Your invoice will be in the app. Never pay a technician in cash.
            </Body>
            <Button label={autoMatch ? 'Find me a technician' : 'See available technicians'} onPress={request} busy={busy} />
          </>
        )}
        <Button label="Business account" variant="secondary" onPress={() => router.push('/business')} />
        <Button label="Sign out" variant="secondary" onPress={() => void unregisterPush().then(() => supabase.auth.signOut())} />
      </ScrollView>
    </Screen>
  );
}
