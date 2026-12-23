import type { CourierPackage, PackageEnd } from '@eze/client';
import { DROPOFF_METHOD_INFO, formatPrice, locale, PACKAGE_CATEGORY_INFO, PACKAGE_FAIL_INFO, PACKAGE_PHOTO_INFO, PACKAGE_SIZE_INFO, PICKUP_METHOD_INFO, PROHIBITED_ITEMS, t } from '@eze/client';
import type { DropoffMethod, PackageStage, PickupMethod } from '@eze/shared';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Pressable, Text, View } from 'react-native';
import { openMaps } from '@/lib/openMaps';
import { type ProofPhoto, takePackagePhoto, usePhotoLinks, whereNow } from '@/lib/packagePhoto';
import { prettyPhone } from '@/lib/phone';
import { api } from '@/lib/supabase';
import { Badge, Body, Button, Card, Choice, Field, Icon, Page, Subtitle, UI } from '@/lib/ui';

/** Where the courier is, in their own words. */
const STEP_TEXT: Record<PackageStage, string> = {
  draft: 'Package delivery', searching: 'Package delivery', accepted: 'Go to the pickup', to_pickup: 'Going to the pickup', at_pickup: 'At the pickup', on_the_way: 'Take it to the drop-off', at_dropoff: 'At the drop-off',
  returning: 'Take it back to the pickup address', delivered: 'Delivered', returned: 'Returned', cancelled: 'Cancelled', expired: 'Cancelled',
};

/** Everything the courier does with one package, one step at a time: pickup, check, drive, hand over, or bring it back. */
export default function DeliveryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [p, setP] = useState<CourierPackage | null>(null);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<ProofPhoto | null>(null);
  const [checks, setChecks] = useState({ sealed: false, matches: false, allowed: false });
  const [showList, setShowList] = useState(false);
  const [pin, setPin] = useState('');
  const [receivedBy, setReceivedBy] = useState('');
  const [handOver, setHandOver] = useState(false);
  const links = usePhotoLinks(p?.photos.map((f) => f.storage_path) ?? []);
  const load = useCallback(() => api.courier.package(id).then(setP), [id]);
  useFocusEffect(useCallback(() => void load().catch((e) => Alert.alert(t('Error'), (e as Error).message)), [load]));
  const over = !!p && ['delivered', 'returned', 'cancelled', 'expired'].includes(p.stage);
  // The customer can switch to "leave at the door" or make a new code while we drive.
  useEffect(() => {
    if (!p || over) return;
    const timer = setInterval(() => void load().catch(() => {}), 10_000);
    return () => clearInterval(timer);
  }, [p, over, load]);

  if (!p) return <Page header><Stack.Screen options={{ title: t('Delivery') }} /><ActivityIndicator color={UI.green} /></Page>;

  async function act(fn: () => Promise<CourierPackage | unknown>) {
    setBusy(true);
    try {
      await fn();
      setPhoto(null);
    } catch (e) {
      Alert.alert(t('Could not update the job'), (e as Error).message);
    } finally {
      setBusy(false);
      await load().catch(() => {});
    }
  }
  async function snap() {
    setBusy(true);
    try {
      const f = await takePackagePhoto();
      if (f) setPhoto(f);
    } catch (e) {
      Alert.alert(t('Photo'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const time = (s: string) => new Date(s).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
  const problem = (mode: 'refuse' | 'fail') => router.push({ pathname: '/package/[id]/problem', params: { id, mode } });

  const photoBox = (hint: string) =>
    photo ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Image source={{ uri: photo.uri }} style={{ width: 84, height: 84, borderRadius: 14 }} accessibilityLabel={t('Photo')} />
        <View style={{ flex: 1 }}><Button label={t('Take it again')} variant="secondary" icon="camera-outline" busy={busy} onPress={() => void snap()} /></View>
      </View>
    ) : (
      <View style={{ gap: 6 }}>
        <Button label={t('Take photo')} variant="secondary" icon="camera-outline" busy={busy} onPress={() => void snap()} />
        <Body muted>{hint}</Body>
      </View>
    );

  const place = (side: 'pickup' | 'dropoff') => {
    const e: PackageEnd<PickupMethod | DropoffMethod> = p[side];
    const how = side === 'pickup' ? PICKUP_METHOD_INFO[p.pickup.method].label : DROPOFF_METHOD_INFO[p.dropoff.method].label;
    return (
      <Card>
        <Text style={{ fontSize: 13, fontWeight: '700', color: UI.muted }}>{side === 'pickup' ? t('Pickup') : t('Drop-off')}</Text>
        <Text style={{ fontSize: 18, fontWeight: '800', color: UI.ink }}>{e.address}</Text>
        {e.unit ? <Body>{e.unit}</Body> : null}
        <Badge label={t(how)} tone="green" />
        {e.instructions ? <Body muted>“{e.instructions}”</Body> : null}
        {e.name ? <Body>{e.name}</Body> : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Button label={t('Directions')} variant="secondary" icon="navigate-outline" onPress={() => openMaps(e.lat, e.lng, e.address)} /></View>
          {e.phone ? <View style={{ flex: 1 }}><Button label={t('Call')} variant="secondary" icon="call-outline" onPress={() => void Linking.openURL(`tel:${e.phone}`)} /></View> : null}
        </View>
        {e.phone ? <Body muted>{prettyPhone(e.phone)}</Body> : null}
      </Card>
    );
  };

  const leave = p.dropoff.method === 'leave';
  const canDeliver = p.pinRequired ? pin.length === 4 && p.pinAttemptsLeft > 0 : !!photo && (leave || receivedBy.trim().length > 0);
  const deliverForm = (
    <Card>
      <Subtitle>{leave ? t('Leave it at the door') : t('Hand it over')}</Subtitle>
      {p.pinRequired ? (
        <>
          <Field
            label={t('4-digit code from the person')}
            value={pin}
            onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            maxLength={4}
            style={{ fontSize: 30, letterSpacing: 12, textAlign: 'center', fontWeight: '800' }}
          />
          <Body muted>
            {p.pinAttemptsLeft === 0 ? t('Too many wrong codes. The customer can get a new code in their app.')
              : p.pinAttemptsLeft < 5 ? t('{n} tries left', { n: p.pinAttemptsLeft }) : t('They find it in the app or in the link we texted them. Give the package once the code works.')}
          </Body>
        </>
      ) : (
        <>
          {leave ? null : <Field label={t('Who took it?')} value={receivedBy} onChangeText={setReceivedBy} maxLength={120} />}
          {photoBox(leave ? t('Show the package and the door number.') : t('Show the package being handed over. No faces, please.'))}
        </>
      )}
      <Button
        label={t('Delivered')}
        icon="checkmark"
        disabled={!canDeliver}
        busy={busy}
        onPress={() => void act(async () => {
          const at = await whereNow();
          try {
            await api.courier.deliver(id, p.pinRequired ? { pin, ...at } : { photoPath: photo!.path, receivedBy: receivedBy.trim() || undefined, ...at });
          } finally {
            setPin('');
          }
        })}
      />
    </Card>
  );

  const checkList: [keyof typeof checks, string][] = [
    ['sealed', t('It is sealed and packed safely')],
    ['matches', t('Size and weight match the order')],
    ['allowed', t('Nothing makes me think it is not allowed')],
  ];
  return (
    <Page header>
      <Stack.Screen options={{ title: t('Delivery') }} />
      <Card tone={p.stage === 'cancelled' || p.stage === 'returning' ? 'yellow' : 'green'}>
        <Text style={{ fontSize: 20, fontWeight: '800', color: UI.ink }}>{t(STEP_TEXT[p.stage])}</Text>
        {!over && p.stage !== 'returning' ? <Body>{t('Deliver by {time}', { time: time(p.deliverBy) })}</Body> : null}
        {p.stage === 'returning' && p.failReason ? <Body>{t(PACKAGE_FAIL_INFO[p.failReason].label)}</Body> : null}
        <Body>{t('You earn {amount}, paid through the app. Never accept cash.', { amount: formatPrice(p.payoutCents, p.currency) })}</Body>
      </Card>

      {p.stage === 'accepted' || p.stage === 'to_pickup' ? (
        <>
          {place('pickup')}
          <Button
            label={p.stage === 'accepted' ? t("I'm on my way") : t("I'm at the pickup")}
            busy={busy}
            onPress={() => void act(() => api.jobs.setStatus(id, p.stage === 'accepted' ? 'en_route' : 'arrived'))}
          />
        </>
      ) : null}

      {p.stage === 'at_pickup' ? (
        <>
          {place('pickup')}
          <Card>
            <Subtitle>{t('Check the package')}</Subtitle>
            {checkList.map(([k, label]) => <Choice key={k} multi label={label} selected={checks[k]} onPress={() => setChecks({ ...checks, [k]: !checks[k] })} />)}
            <Button label={showList ? t('Hide the list') : t("What's not allowed?")} variant="ghost" onPress={() => setShowList(!showList)} />
            {showList ? PROHIBITED_ITEMS.map((x) => <Body key={x.label} muted>• {t(x.label)}</Body>) : null}
            {photoBox(t('One clear photo of the closed package.'))}
          </Card>
          <Button label={t('I have the package')} icon="cube-outline" disabled={!photo || !Object.values(checks).every(Boolean)} busy={busy} onPress={() => void act(() => api.courier.pickedUp(id, photo!.path))} />
          <Button label={t("I can't take this package")} variant="danger" onPress={() => problem('refuse')} />
        </>
      ) : null}

      {p.stage === 'on_the_way' ? (
        <>
          {place('dropoff')}
          <Button label={t("I'm at the drop-off")} busy={busy} onPress={() => void act(() => api.courier.atDropoff(id))} />
        </>
      ) : null}

      {p.stage === 'at_dropoff' ? (
        <>
          {place('dropoff')}
          {deliverForm}
          <Button label={t("I can't deliver it")} variant="danger" onPress={() => problem('fail')} />
        </>
      ) : null}

      {p.stage === 'returning' ? (
        <>
          <Body>{t('Bring the package back to the pickup address. You are paid for the trip back too.')}</Body>
          {place('pickup')}
          {handOver ? deliverForm : (
            <Card>
              <Subtitle>{t('Give it back')}</Subtitle>
              {photoBox(t('Show the package where you returned it.'))}
              <Button label={t('Package returned')} icon="return-down-back-outline" disabled={!photo} busy={busy} onPress={() => void act(async () => api.courier.returned(id, { photoPath: photo!.path, ...(await whereNow()) }))} />
            </Card>
          )}
          <Button label={handOver ? t('Never mind') : t('They showed up: deliver it now')} variant="ghost" onPress={() => { setHandOver(!handOver); setPhoto(null); }} />
        </>
      ) : null}

      <Card>
        <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('Package')}</Text>
        <Body>{[t(PACKAGE_SIZE_INFO[p.size].label), `${p.weightKg.toLocaleString(locale())} kg`, t(PACKAGE_CATEGORY_INFO[p.category].label)].join(' · ')}</Body>
        <Body muted>{p.contents}</Body>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {p.photos.map((f) => links[f.storage_path] ? (
            <View key={f.storage_path} style={{ gap: 4 }}>
              <Image source={{ uri: links[f.storage_path] }} style={{ width: 96, height: 96, borderRadius: 12, backgroundColor: UI.line }} accessibilityLabel={t(PACKAGE_PHOTO_INFO[f.kind].label)} />
              <Text style={{ fontSize: 13, color: UI.muted }}>{f.kind === 'package' ? t('From the customer') : t(PACKAGE_PHOTO_INFO[f.kind].label)}</Text>
            </View>
          ) : null)}
        </View>
      </Card>

      {!over ? (
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/chat/[id]', params: { id, name: '' } })} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, opacity: pressed ? 0.7 : 1 })}>
          <Icon name="chatbubble-ellipses-outline" color={UI.greenDark} />
          <Text style={{ fontSize: 16, fontWeight: '700', color: UI.greenDark }}>{t('Message the customer')}</Text>
        </Pressable>
      ) : null}
      {p.stage === 'accepted' || p.stage === 'to_pickup' ? (
        <Button label={t("I can't do this delivery")} variant="danger" onPress={() => router.push({ pathname: '/job/[id]/hand-back', params: { id } })} />
      ) : null}
      {over ? <Button label={t('Back to Home')} onPress={() => router.dismissTo('/')} /> : null}
    </Page>
  );
}
