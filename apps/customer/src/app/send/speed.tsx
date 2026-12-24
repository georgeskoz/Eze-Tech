import type { PackageOption } from '@eze/client';
import { formatPrice, locale, PACKAGE_SPEED_INFO, t } from '@eze/client';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { draft, useDraft } from '@/lib/sendPackage';
import { api } from '@/lib/supabase';
import { TileMap } from '@/lib/TileMap';
import { Badge, Body, Button, Card, Icon, Page, Steps, TopBar, UI } from '@/lib/ui';

/** Step 3: the trip on the map, the kind of vehicle, and two choices of time and price. */
export default function SendSpeed() {
  const d = useDraft();
  const [error, setError] = useState<string | null>(null);
  const { pickup, dropoff, size, weightKg, quote } = d;

  const load = useCallback(() => {
    if (!pickup.spot || !dropoff.spot || !size) return;
    setError(null);
    api.packages.quote({ pickup: pickup.spot, dropoff: dropoff.spot, size, weightKg })
      .then((q) => draft.set({ quote: q }))
      .catch((e) => setError((e as Error).message));
  }, [pickup.spot, dropoff.spot, size, weightKg]);
  useEffect(load, [load]);
  const pins = useMemo(() => [
    ...(pickup.spot ? [{ ...pickup.spot, icon: 'cube' as const, tone: 'forest' as const, label: t('Pickup') }] : []),
    ...(dropoff.spot ? [{ ...dropoff.spot, icon: 'location' as const, tone: 'yellow' as const, label: t('Drop-off') }] : []),
  ], [pickup.spot, dropoff.spot]);

  const time = (s: string) => new Date(s).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
  const option = (o: PackageOption) => {
    const on = d.speed === o.speed;
    return (
      <Pressable
        key={o.speed}
        accessibilityRole="radio"
        accessibilityState={{ checked: on }}
        onPress={() => draft.set({ speed: o.speed })}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, borderWidth: 2, borderColor: on ? UI.forest : UI.line, backgroundColor: on ? UI.mint : UI.surface, opacity: pressed ? 0.85 : 1 })}
      >
        <Icon name={on ? 'radio-button-on' : 'radio-button-off'} size={26} color={on ? UI.forest : '#B4C2B8'} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t(PACKAGE_SPEED_INFO[o.speed].label)}</Text>
            {o.speed === 'standard' ? <Badge label={t('Save {amount}', { amount: formatPrice(quote!.options[0]!.totalCents - o.totalCents, quote!.currency) })} tone="yellow" /> : null}
          </View>
          <Text style={{ fontSize: 15, color: UI.ink }}>{t('Delivered by {time}', { time: time(o.deliverBy) })}</Text>
          <Text style={{ fontSize: 14, color: UI.muted }}>
            {o.speed === 'standard' ? t('Picked up when a courier is free')
              : quote!.courierMinutes != null ? t('Courier {n} min away', { n: quote!.courierMinutes }) : t('We start looking for a courier right away')}
          </Text>
        </View>
        <Text style={{ fontSize: 18, fontWeight: '800', color: UI.ink }}>{formatPrice(o.totalCents, quote!.currency)}</Text>
      </Pressable>
    );
  };

  return (
    <Page top={<TopBar title={t('Delivery options')} subtitle={quote ? t('{n} km trip', { n: quote.distanceKm.toLocaleString(locale()) }) : undefined} />} footer={<Button label={t('Continue')} disabled={!quote} onPress={() => router.push('/send/review')} />}>
      <Card><Steps current={2} total={4} label={t('Step {n} of {total}', { n: 3, total: 4 })} tags={[t('Speed and price')]} /></Card>
      <TileMap pins={pins} style={{ height: 200, borderRadius: 20 }} />
      {error ? <Card tone="yellow"><Body>{error}</Body><Button label={t('Try again')} variant="secondary" icon="refresh" onPress={load} /></Card> : null}
      {!quote && !error ? <ActivityIndicator color={UI.green} /> : null}
      {quote ? (
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: UI.yellow, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={quote.needsCar ? 'car' : 'bicycle'} size={28} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: UI.ink }}>{quote.needsCar ? t('Car') : t('Car, motorcycle or bike')}</Text>
              <Body muted>{quote.needsCar ? t('Room for bigger and heavier packages') : t('Whichever courier gets there first')}</Body>
            </View>
          </View>
          {quote.options.map(option)}
          <Body muted>{t('Prices include sales tax.')}</Body>
        </Card>
      ) : null}
      {quote && quote.courierMinutes == null ? (
        <Card tone="yellow" style={{ flexDirection: 'row', gap: 10 }}>
          <Icon name="time-outline" />
          <View style={{ flex: 1 }}><Body>{t('No courier is free nearby right now. You can still order: we keep looking, and you pay nothing if nobody takes it.')}</Body></View>
        </Card>
      ) : null}
    </Page>
  );
}
