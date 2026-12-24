import type { MyProfile, PackageConfig } from '@eze/client';
import { DROPOFF_METHOD_INFO, formatPrice, PICKUP_METHOD_INFO, t } from '@eze/client';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { placeAt } from '@/lib/geo';
import { draft, type Side, useDraft } from '@/lib/sendPackage';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Icon, Page, Segments, Steps, TopBar, UI } from '@/lib/ui';
import { useWhereAmI } from '@/lib/useWhereAmI';

/** Step 1: sending or receiving, and the two addresses. The customer's own end is filled in from where they are. */
export default function SendStart() {
  const d = useDraft();
  const { where, error, refresh } = useWhereAmI();
  const [config, setConfig] = useState<PackageConfig | null>(null);
  const [me, setMe] = useState<MyProfile | null>(null);

  useEffect(() => {
    api.me.get().then(setMe).catch(() => {});
  }, []);
  useEffect(() => {
    if (!where) return;
    api.packages.config(where).then(setConfig).catch(() => {});
    void placeAt(where.lat, where.lng).then((p) => {
      const now = draft.get();
      const mine: Side = now.direction === 'sending' ? 'pickup' : 'dropoff';
      if (now[mine].spot) return;
      draft.setSide(mine, { spot: { lat: p.lat, lng: p.lng, countryCode: p.countryCode ?? where.countryCode, regionCode: p.regionCode ?? where.regionCode }, address: p.address });
    });
  }, [where]);
  useEffect(() => {
    const now = draft.get();
    const mine: Side = now.direction === 'sending' ? 'pickup' : 'dropoff';
    if (me && !now[mine].name) draft.setSide(mine, { name: me.full_name ?? '', phone: me.phone ?? '' });
  }, [me]);

  const end = (side: Side, icon: 'radio-button-on' | 'location') => {
    const p = d[side];
    const how = side === 'pickup' ? PICKUP_METHOD_INFO[d.pickup.method].label : DROPOFF_METHOD_INFO[d.dropoff.method].label;
    return (
      <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/send/spot', params: { side } })} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, opacity: pressed ? 0.7 : 1 })}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: side === 'pickup' ? UI.mint : UI.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} color={side === 'pickup' ? UI.forest : UI.ink} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: UI.muted }}>{side === 'pickup' ? t('Pickup') : t('Drop-off')}</Text>
          <Text numberOfLines={2} style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{p.address || (side === 'pickup' ? t('Where do we pick it up?') : t('Where does it go?'))}</Text>
          {p.ready ? <Text style={{ fontSize: 14, color: UI.muted }}>{[p.name, p.unit, t(how)].filter(Boolean).join(' · ')}</Text>
            : p.address ? <Text style={{ fontSize: 14, color: UI.danger }}>{t('Add contact and door details')}</Text> : null}
        </View>
        <Icon name="chevron-forward" size={18} color={UI.muted} />
      </Pressable>
    );
  };
  const next = !d.pickup.ready ? 'pickup' : !d.dropoff.ready ? 'dropoff' : null;
  return (
    <Page
      top={<TopBar title={t('Send a package')} subtitle={config?.fromCents != null ? t('From {price}, across town', { price: formatPrice(config.fromCents, config.currency) }) : t('Across town, today')} />}
      footer={
        <Button
          label={next === 'pickup' ? t('Set the pickup') : next === 'dropoff' ? t('Set the drop-off') : t('Continue')}
          disabled={config?.available === false}
          onPress={() => (next ? router.push({ pathname: '/send/spot', params: { side: next } }) : router.push('/send/package'))}
        />
      }
    >
      <Card><Steps current={0} total={4} label={t('Step {n} of {total}', { n: 1, total: 4 })} tags={[t('Addresses')]} /></Card>
      <Segments value={d.direction} onChange={draft.turn} options={[{ value: 'sending', text: t("I'm sending") }, { value: 'receiving', text: t("I'm receiving") }]} />
      {config?.available === false ? <Card tone="yellow"><Body>{t("Package delivery isn't available in this area yet")}</Body></Card> : null}
      {error && !where ? (
        <Card><Body>{error}</Body><Button label={t('Try again')} variant="secondary" icon="location-outline" onPress={() => void refresh()} /></Card>
      ) : !where && !d.pickup.address && !d.dropoff.address ? <ActivityIndicator color={UI.green} /> : null}
      <Card style={{ gap: 0 }}>
        {end('pickup', 'radio-button-on')}
        <View style={{ height: 1, backgroundColor: UI.line, marginLeft: 58 }} />
        {end('dropoff', 'location')}
      </Card>
      <Card tone="green">
        {([
          ['navigate-outline', t('Follow the courier live, and share the link')],
          ['keypad-outline', t('A code or a photo proves every delivery')],
          ['card-outline', t('Charged only when the delivery is over')],
        ] as const).map(([icon, text]) => (
          <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Icon name={icon} size={20} color={UI.forest} />
            <View style={{ flex: 1 }}><Body>{text}</Body></View>
          </View>
        ))}
      </Card>
      <Button label={t("What can't I send?")} variant="ghost" icon="alert-circle-outline" onPress={() => router.push('/send/rules')} />
    </Page>
  );
}
