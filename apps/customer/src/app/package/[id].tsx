import type { CustomerPackage } from '@eze/client';
import { DROPOFF_METHOD_INFO, formatPrice, locale, PACKAGE_FAIL_INFO, PACKAGE_PHOTO_INFO, PACKAGE_PRICE_INFO, PACKAGE_REFUSE_INFO, PACKAGE_SIZE_INFO, PACKAGE_STAGE_INFO, PICKUP_METHOD_INFO, t } from '@eze/client';
import type { PackageRefuseReason, PackageStage } from '@eze/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, Share, Text, View } from 'react-native';
import { printInvoice, shareInvoice } from '@/lib/invoice';
import { usePhotoLinks } from '@/lib/packagePhoto';
import { RateTechnician } from '@/lib/RateTechnician';
import { ReportProblem } from '@/lib/ReportProblem';
import { api, supabase } from '@/lib/supabase';
import { type Pin, TileMap } from '@/lib/TileMap';
import { Avatar, Body, Button, Card, Icon, type IconName, MoneyRow, Page, Stars, TopBar, UI } from '@/lib/ui';

const MOVING: PackageStage[] = ['accepted', 'to_pickup', 'at_pickup', 'on_the_way', 'at_dropoff', 'returning'];
const BEFORE_PICKUP: PackageStage[] = ['draft', 'searching', 'accepted', 'to_pickup', 'at_pickup'];
const STEPS_TEXT = ['Courier found', 'At the pickup', 'Picked up', 'At the drop-off', 'Delivered'];
/** How many of the steps above are done at each stage. */
const PROGRESS: Record<PackageStage, number> = { draft: 0, searching: 0, accepted: 1, to_pickup: 1, at_pickup: 2, on_the_way: 3, at_dropoff: 4, returning: 4, delivered: 5, returned: 4, cancelled: 0, expired: 0 };

/** One package, live: where it is, the code, the courier, proof of delivery, and what it cost. */
export default function PackageScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [p, setP] = useState<CustomerPackage | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = useCallback(() => api.packages.get(id).then(setP), [id]);
  const links = usePhotoLinks(p?.photos.map((f) => f.storage_path) ?? []);
  const live = !!p && !['delivered', 'returned', 'cancelled', 'expired'].includes(p.stage);

  useEffect(() => {
    refresh().catch((e) => Alert.alert(t('Error'), (e as Error).message));
    const ch = supabase
      .channel(`package-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'jobs', filter: `id=eq.${id}` }, () => void refresh().catch(() => {}))
      .subscribe();
    return () => void supabase.removeChannel(ch);
  }, [id, refresh]);
  // The courier's position isn't pushed to us: ask again every 10 seconds while it moves.
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => void refresh().catch(() => {}), 10_000);
    return () => clearInterval(timer);
  }, [live, refresh]);

  const pins = useMemo<Pin[]>(() => !p ? [] : [
    { lat: p.pickup.lat, lng: p.pickup.lng, icon: 'cube', tone: 'forest', label: t('Pickup') },
    { lat: p.dropoff.lat, lng: p.dropoff.lng, icon: 'location', tone: 'yellow', label: t('Drop-off') },
    ...(p.live ? [{ lat: p.live.lat, lng: p.live.lng, icon: 'car' as const, tone: 'ink' as const, label: t('Courier') }] : []),
  ], [p]);

  if (!p) return <Page top={<TopBar title={t('Your package')} />}><ActivityIndicator color={UI.green} /></Page>;
  const price = (c: number) => formatPrice(c, p.currency);
  const time = (s: string | Date) => new Date(s).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
  const name = p.courier?.name ?? t('your courier');
  const other = p.direction === 'sending' ? p.dropoff : p.pickup;
  const moving = MOVING.includes(p.stage);
  const late = moving && new Date(p.deliverBy).getTime() < Date.now();

  async function act(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      Alert.alert(t('Something went wrong'), (e as Error).message);
    } finally {
      setBusy(null);
      await refresh().catch(() => {});
    }
  }
  const ask = (title: string, text: string, yes: string, fn: () => void) =>
    Alert.alert(title, text, [{ text: t('Never mind'), style: 'cancel' }, { text: yes, onPress: fn }]);

  const under =
    p.stage === 'searching' ? t('We ring the nearest couriers one by one. This usually takes a few minutes.')
    : p.stage === 'returning' ? t("{reason}. {name} is bringing it back.", { reason: p.failReason ? t(PACKAGE_FAIL_INFO[p.failReason].label) : '', name })
    : p.stage === 'delivered' ? (p.receivedBy ? t('Received by {name} at {time}', { name: p.receivedBy, time: time(p.finishedAt!) }) : p.pinConfirmed ? t('Confirmed with the code at {time}', { time: time(p.finishedAt!) }) : t('Left at the door at {time}', { time: time(p.finishedAt!) }))
    : p.stage === 'returned' ? t('Back at the pickup address at {time}', { time: time(p.finishedAt!) })
    : p.stage === 'cancelled' ? (p.cancelledByCourier ? t(PACKAGE_REFUSE_INFO[(p.cancelReason?.split(':')[0] ?? 'other') as PackageRefuseReason]?.label ?? 'Something else') : t('You were not charged.'))
    : p.stage === 'expired' ? t('Sorry, nobody nearby could take it. You were not charged.')
    : p.live ? (p.live.to === 'pickup' ? t('{n} min from the pickup', { n: p.live.etaMinutes }) : t('{n} min from the drop-off', { n: p.live.etaMinutes }))
    : late ? t('Running late. Sorry about that.') : t('Expected by {time}', { time: time(p.deliverBy) });

  return (
    <Page top={<TopBar title={t(PACKAGE_STAGE_INFO[p.stage].label)} subtitle={t('Package to {name}', { name: p.dropoff.name ?? p.dropoff.address })} onBack={() => (router.canGoBack() ? router.back() : router.replace('/jobs'))} />}>
      {live ? <TileMap pins={pins} style={{ height: 220, borderRadius: 20 }} /> : null}
      <Card tone={p.stage === 'delivered' || moving ? 'green' : 'yellow'} style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {p.stage === 'searching' ? <ActivityIndicator color={UI.forest} /> : <Icon name={p.stage === 'delivered' ? 'checkmark-circle' : p.stage === 'cancelled' || p.stage === 'expired' ? 'close-circle-outline' : 'time-outline'} size={26} color={UI.forest} />}
          <Text style={{ flex: 1, fontSize: 17, fontWeight: '700', color: UI.ink }}>{under}</Text>
        </View>
        {p.stage !== 'cancelled' && p.stage !== 'expired' ? (
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', gap: 5 }}>
              {STEPS_TEXT.map((s, i) => <View key={s} style={{ flex: 1, height: 7, borderRadius: 4, backgroundColor: i < PROGRESS[p.stage] ? UI.forest : '#C5DDD0' }} />)}
            </View>
            {moving && p.live && !late && p.stage !== 'returning' ? <Body muted>{t('Expected by {time}', { time: time(p.deliverBy) })}</Body> : null}
          </View>
        ) : null}
      </Card>

      {p.pin && live ? (
        <Card style={{ gap: 8, borderWidth: 2, borderColor: UI.yellow }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('Delivery code')}</Text>
          <Text selectable accessibilityLabel={p.pin.split('').join(' ')} style={{ fontSize: 40, fontWeight: '800', letterSpacing: 12, textAlign: 'center', color: UI.forest }}>{p.pin}</Text>
          <Body muted>{p.direction === 'sending' ? t('Share it with {name}. The courier asks for it when handing over the package, never by phone.', { name: other.name ?? '' }) : t('Give it to the courier when the package is in your hands, never by phone.')}</Body>
          {p.pinLocked ? <Text style={{ color: UI.danger, fontWeight: '700' }}>{t('Too many wrong tries. Make a new code.')}</Text> : null}
          <Button label={t('New code')} variant={p.pinLocked ? 'primary' : 'ghost'} busy={busy === 'pin'} onPress={() => void act('pin', () => api.packages.newPin(id))} />
        </Card>
      ) : null}

      {live && p.stage !== 'draft' ? (
        <Button
          label={p.direction === 'sending' ? t('Share live tracking with {name}', { name: other.name ?? '' }) : t('Share the pickup link with {name}', { name: other.name ?? '' })}
          icon="share-outline"
          variant="secondary"
          onPress={() => void Share.share({ message: t('Follow the package here: {url}', { url: p.trackingUrl }) }).catch(() => {})}
        />
      ) : null}

      {p.courier && p.stage !== 'cancelled' ? (
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Avatar name={p.courier.name} uri={p.courier.avatarUrl} size={56} soft />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: UI.ink }}>{p.courier.name ?? t('Courier')}</Text>
              <Stars avg={p.courier.ratingAvg} count={p.courier.ratingCount} />
              {p.courier.vehicleText ? <Text style={{ fontSize: 14, color: UI.muted }}>{p.courier.vehicleText}</Text> : null}
            </View>
          </View>
          {moving ? <Button label={t('Message {name}', { name })} icon="chatbubble-ellipses-outline" variant="secondary" onPress={() => router.push({ pathname: '/chat/[id]', params: { id, name: p.courier?.name ?? '', kind: 'package' } })} /> : null}
        </Card>
      ) : null}

      {p.photos.length ? (
        <Card>
          <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('Photos')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {p.photos.map((f) => (
              <View key={f.storage_path} style={{ width: '47%', gap: 6 }}>
                {links[f.storage_path] ? <Image source={{ uri: links[f.storage_path] }} accessibilityLabel={t(PACKAGE_PHOTO_INFO[f.kind].label)} style={{ width: '100%', height: 130, borderRadius: 14, backgroundColor: UI.line }} /> : <View style={{ height: 130, borderRadius: 14, backgroundColor: UI.line }} />}
                <Text style={{ fontSize: 14, color: UI.muted }}>{t(PACKAGE_PHOTO_INFO[f.kind].label)} · {time(f.created_at)}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {(p.stage === 'delivered' || p.stage === 'returned') && !p.hasReview && ['completed', 'paid'].includes(p.status) && p.courier ? <RateTechnician jobId={id} name={p.courier.name ?? t('your courier')} onDone={() => void refresh()} /> : null}
      {p.hasReview ? <Body muted center>{t('Thanks for your rating!')}</Body> : null}

      <Card style={{ gap: 14 }}>
        <End icon="cube-outline" title={p.pickup.address} text={[p.pickup.name, p.pickup.unit, t(PICKUP_METHOD_INFO[p.pickup.method].label)]} />
        <End icon="location-outline" title={p.dropoff.address} text={[p.dropoff.name, p.dropoff.unit, t(DROPOFF_METHOD_INFO[p.dropoff.method].label)]} />
        <End icon="pricetag-outline" title={p.contents} text={[t(PACKAGE_SIZE_INFO[p.size].label), `${p.weightKg.toLocaleString(locale())} kg`]} />
      </Card>

      {p.stage !== 'cancelled' && p.stage !== 'expired' ? (
        <Card>
          <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{['captured', 'refunded', 'partially_refunded'].includes(p.paymentStatus) ? t('Receipt') : t('Price')}</Text>
          {p.priceLines.map((l) => <MoneyRow key={l.code} label={t(PACKAGE_PRICE_INFO[l.code].label)} amount={price(l.amount_cents)} />)}
          {p.stage === 'returned' ? <MoneyRow label={t('Trip back')} amount={price(p.returnFeeCents)} /> : null}
          {p.taxes.map((x) => <MoneyRow key={x.name} label={`${t(x.name)} (${Number(x.rate)}%)`} amount={price(x.amount_cents)} />)}
          {p.tipCents ? <MoneyRow label={t('Tip')} amount={price(p.tipCents)} /> : null}
          <View style={{ height: 1, backgroundColor: UI.line, marginVertical: 4 }} />
          <MoneyRow label={t('Total')} amount={price(p.totalCents)} bold />
          {p.stage === 'delivered' || p.stage === 'returned' ? (
            <>
              <Button label={t('Email or share invoice')} variant="secondary" icon="share-outline" onPress={() => shareInvoice(id).catch((e) => Alert.alert(t('Invoice'), (e as Error).message))} />
              <Button label={t('Print invoice')} variant="secondary" icon="print-outline" onPress={() => printInvoice(id).catch((e) => Alert.alert(t('Invoice'), (e as Error).message))} />
            </>
          ) : null}
        </Card>
      ) : null}

      {live && p.dropoff.method !== 'leave' && p.stage !== 'draft' ? (
        <Button label={t('Leave it at the door instead')} variant="ghost" busy={busy === 'leave'}
          onPress={() => ask(t('Leave it at the door instead'), t('Nobody has to be there, and the code is no longer needed. The courier takes a photo as proof.'), t('Leave at the door'), () => void act('leave', () => api.packages.leaveAtDoor(id)))} />
      ) : null}
      {BEFORE_PICKUP.includes(p.stage) ? (
        <Button label={t('Cancel delivery')} variant="ghost" busy={busy === 'cancel'}
          onPress={() => ask(t('Cancel delivery'), t('Free until the courier has the package.'), t('Yes, cancel'), () => void act('cancel', () => api.jobs.cancel(id)))} />
      ) : null}
      {p.stage === 'cancelled' || p.stage === 'expired' ? <Button label={t('Send a package')} onPress={() => router.push('/send')} /> : null}
      {p.courier && ['completed', 'paid', 'reviewed', 'cancelled'].includes(p.status) ? <ReportProblem jobId={id} currency={p.currency} kind="package" /> : null}
    </Page>
  );
}

function End({ icon, title, text }: { icon: IconName; title: string; text: (string | null)[] }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <Icon name={icon} color={UI.forest} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{title}</Text>
        <Text style={{ fontSize: 14, color: UI.muted }}>{text.filter(Boolean).join(' · ')}</Text>
      </View>
    </View>
  );
}
