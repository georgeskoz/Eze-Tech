import type { CourierSetup } from '@eze/client';
import { PROHIBITED_ITEMS, t } from '@eze/client';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Switch, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Choice, Hero, Icon, ListRow, Page, Subtitle, UI } from '@/lib/ui';

const VEHICLE_TEXT: Record<string, string> = {
  car: 'Car: packages of every size',
  motorcycle: 'Motorcycle: envelopes and small packages up to 5 kg',
  bicycle: 'Bicycle: small packages, trips up to 8 km',
  transit: 'Transit: small packages, trips up to 8 km',
  walk: 'On foot: small packages, trips up to 8 km',
};

/** "Deliver packages too": what it takes, the rules, and the on/off choice. Eze-Tech approves each courier. */
export default function Deliveries() {
  const [s, setS] = useState<CourierSetup | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  useFocusEffect(useCallback(() => void api.courier.setup().then(setS).catch((e) => Alert.alert(t('Error'), (e as Error).message)), []));

  async function set(offers: boolean) {
    setBusy(true);
    try {
      setS(await api.courier.setOffers(offers, s?.termsVersion));
    } catch (e) {
      Alert.alert(t('Package deliveries'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!s) return <Page header><Stack.Screen options={{ title: t('Package deliveries') }} /><ActivityIndicator color={UI.green} /></Page>;

  const drives = s.transport_mode === 'car' || s.transport_mode === 'motorcycle';
  const documents = () => router.push({ pathname: '/onboarding', params: { step: 'documents', edit: '1' } });
  const need = (ok: boolean, title: string, subtitle: string, onPress: () => void) => (
    <ListRow icon={ok ? 'checkmark-circle' : 'ellipse-outline'} title={title} subtitle={subtitle} onPress={onPress} />
  );
  const ready = !!s.transport_mode && (!drives || (s.has_licence && s.has_insurance));
  const waiting = s.offers && !s.approved_at;
  return (
    <Page header>
      <Stack.Screen options={{ title: t('Package deliveries') }} />
      <Hero icon="cube-outline" tone="green" title={t('Earn more between repairs')} subtitle={t('Pick up a package, bring it across town, and keep all of your tips.')} />

      {s.approved_at ? (
        <Card tone="green" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{s.offers ? t('You get package requests') : t('Package requests are off')}</Text>
            <Body muted>{t('They ring like repairs while you are online.')}</Body>
          </View>
          <Switch value={s.offers} disabled={busy} onValueChange={(v) => void set(v)} trackColor={{ true: UI.green }} accessibilityLabel={t('Package deliveries')} />
        </Card>
      ) : null}
      {waiting ? (
        <Card tone="yellow">
          <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('Waiting for approval')}</Text>
          <Body>{t('We are checking your documents. We will tell you as soon as you can start.')}</Body>
          <Button label={t('Withdraw my request')} variant="ghost" busy={busy} onPress={() => void set(false)} />
        </Card>
      ) : null}
      {!s.offers && !s.approved_at && s.note ? <Card tone="yellow"><Body>{t('Note from Eze Tech: {note}', { note: s.note })}</Body></Card> : null}

      <Subtitle>{t('What you need')}</Subtitle>
      <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
        {need(!!s.transport_mode, t('How you get around'), s.transport_mode ? t(VEHICLE_TEXT[s.transport_mode] ?? s.transport_mode) : t('Not set up yet'), () => router.push({ pathname: '/onboarding', params: { step: 'work', edit: '1' } }))}
        {drives || !s.transport_mode ? need(s.has_licence, t("Driver's licence"), s.has_licence ? t('Added') : t('Not added yet'), documents) : null}
        {drives || !s.transport_mode ? need(s.has_insurance, t('Vehicle insurance'), s.has_insurance ? t('Added') : t('It must cover paid deliveries. Ask your insurer.'), documents) : null}
      </Card>

      <Subtitle>{t('How it works')}</Subtitle>
      <Card>
        {[
          t('Look at the package before you take it. If it is not sealed or not allowed, refuse it. Never open a package.'),
          t('Take a photo at the pickup. At the drop-off, enter the code or take a photo.'),
          t('If nobody is there, wait and call. Then bring the package back: you are paid for that trip too.'),
          t('Names, phone numbers and addresses are only for this delivery. Never keep or share them.'),
        ].map((x) => (
          <View key={x} style={{ flexDirection: 'row', gap: 10 }}>
            <Icon name="checkmark" size={20} color={UI.greenDark} />
            <View style={{ flex: 1 }}><Body>{x}</Body></View>
          </View>
        ))}
      </Card>
      <Subtitle>{t('Never carry')}</Subtitle>
      <Card>{PROHIBITED_ITEMS.map((x) => <Body key={x.label}>• {t(x.label)}</Body>)}</Card>

      {!s.offers && !s.approved_at ? (
        <>
          <Choice multi label={t('I agree to the courier rules')} detail={t('My vehicle and insurance allow paid deliveries')} selected={agreed} onPress={() => setAgreed(!agreed)} />
          <Button label={t('Ask to deliver packages')} icon="cube-outline" disabled={!ready || !agreed} busy={busy} onPress={() => void set(true)} />
        </>
      ) : null}
    </Page>
  );
}
