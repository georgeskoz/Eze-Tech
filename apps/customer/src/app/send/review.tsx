import type { Organization, PackageConfig } from '@eze/client';
import { ApiError, DROPOFF_METHOD_INFO, formatPrice, locale, PACKAGE_CATEGORY_INFO, PACKAGE_PRICE_INFO, PACKAGE_SIZE_INFO, PACKAGE_SPEED_INFO, PICKUP_METHOD_INFO, PROHIBITED_ITEMS, t } from '@eze/client';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Switch, Text, View } from 'react-native';
import { holdCard } from '@/lib/pay';
import { chosenOption, draft, type Side, toCents, toOrder, totals, useDraft } from '@/lib/sendPackage';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Chip, Choice, Field, Icon, type IconName, MoneyRow, Page, SectionLabel, Steps, TopBar, UI } from '@/lib/ui';

const TIPS = [0, 200, 400, 600];

function Heading({ children, onChange }: { children: string; onChange?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <Text accessibilityRole="header" style={{ flex: 1, fontSize: 18, fontWeight: '800', color: UI.ink }}>{children}</Text>
      {onChange ? (
        <Pressable accessibilityRole="button" onPress={onChange} hitSlop={12}><Text style={{ fontSize: 15, fontWeight: '700', color: UI.forest }}>{t('Change')}</Text></Pressable>
      ) : null}
    </View>
  );
}

/** Step 4: everything on one page. The hold goes on the card, then the first courier is rung. */
export default function SendReview() {
  const d = useDraft();
  const [busy, setBusy] = useState(false);
  const [config, setConfig] = useState<PackageConfig | null>(null);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [customTip, setCustomTip] = useState<string | null>(null);
  const option = chosenOption(d);
  const sum = totals(d);

  useEffect(() => {
    if (d.pickup.spot) api.packages.config(d.pickup.spot).then(setConfig).catch(() => {});
    api.organizations.mine().then((o) => setOrgs(o.filter((x) => x.can_request))).catch(() => {});
  }, [d.pickup.spot]);

  if (!option || !sum || !d.quote || !d.size) return <Page top={<TopBar title={t('Review and pay')} />}><Body muted>{t('Loading…')}</Body></Page>;
  const cur = d.quote.currency;
  const price = (c: number) => formatPrice(c, cur);
  const leave = d.dropoff.method === 'leave';

  async function order() {
    if (!config) return;
    if (!d.agreed) return Alert.alert(t('Package rules'), t('Please read and accept the package rules first.'));
    const input = toOrder(d, config.termsVersion);
    if (!input) return Alert.alert(t('Send a package'), t('Something is missing. Please check each step.'));
    setBusy(true);
    try {
      const p = await api.packages.create(input);
      const drop = () => api.jobs.cancel(p.id, 'Card not added').catch(() => {});
      const held = await holdCard(p.id, { totalShown: true }).catch(async (e) => {
        await drop();
        throw e;
      });
      if (!held) return void (await drop());
      await api.jobs.submit(p.id);
      router.dismissAll();
      router.push({ pathname: '/package/[id]', params: { id: p.id } });
      draft.reset();
    } catch (e) {
      Alert.alert(t('Could not send request'), (e as Error).message);
      // The price moved (or the app is out of date): get a fresh one on the options screen.
      if (e instanceof ApiError && (e.body as { code?: string } | null)?.code === 'PRICE_CHANGED') router.back();
    } finally {
      setBusy(false);
    }
  }

  const end = (side: Side, icon: IconName) => {
    const p = d[side];
    const how = side === 'pickup' ? PICKUP_METHOD_INFO[d.pickup.method].label : DROPOFF_METHOD_INFO[d.dropoff.method].label;
    return (
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Icon name={icon} color={UI.forest} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{[p.address, p.unit].filter(Boolean).join(' · ')}</Text>
          <Text style={{ fontSize: 14, color: UI.muted }}>{p.name} · {t(how)}</Text>
        </View>
      </View>
    );
  };
  return (
    <Page
      top={<TopBar title={t('Review and pay')} subtitle={t('Check it, then we find your courier')} />}
      footer={
        <>
          <Body muted center>{t('We hold {held} on your card now. You pay {total} once it is delivered.', { held: price(sum.held), total: price(sum.total) })}</Body>
          <Button label={t('Send it for {total}', { total: price(sum.total) })} busy={busy} disabled={!config} onPress={() => void order()} />
        </>
      }
    >
      <Card><Steps current={3} total={4} label={t('Step {n} of {total}', { n: 4, total: 4 })} tags={[d.direction === 'sending' ? t("I'm sending") : t("I'm receiving")]} /></Card>
      <Card style={{ gap: 14 }}>
        <Heading onChange={() => router.dismissTo('/send')}>{t('Trip')}</Heading>
        {end('pickup', 'cube-outline')}
        {end('dropoff', 'location-outline')}
      </Card>
      <Card>
        <Heading onChange={() => router.dismissTo('/send/package')}>{t('Package')}</Heading>
        <Body>{[t(PACKAGE_SIZE_INFO[d.size].label), `${d.weightKg.toLocaleString(locale())} kg`, d.category ? t(PACKAGE_CATEGORY_INFO[d.category].label) : ''].filter(Boolean).join(' · ')}</Body>
        <Body muted>{d.contents} · {t('worth {amount}', { amount: price(toCents(d.valueText) ?? 0) })}</Body>
      </Card>
      <Card>
        <Heading onChange={() => router.back()}>{t(PACKAGE_SPEED_INFO[d.speed].label)}</Heading>
        <Body>{t('Delivered by {time}', { time: new Date(option.deliverBy).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) })}</Body>
      </Card>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: UI.mint, alignItems: 'center', justifyContent: 'center' }}><Icon name="keypad-outline" color={UI.forest} /></View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('Delivery code')}</Text>
            <Body muted>{leave ? t('Not used when the package is left at the door. The courier takes a photo instead.') : t('The courier can only finish once the person gives them your 4-digit code.')}</Body>
          </View>
          <Switch trackColor={{ true: UI.green, false: UI.line }} thumbColor="#fff" accessibilityLabel={t('Delivery code')} disabled={leave} value={!leave && d.usePin} onValueChange={(usePin) => draft.set({ usePin })} />
        </View>
      </Card>

      <Card>
        <Heading>{t('Tip your courier')}</Heading>
        <Body muted>{t('The whole tip goes to the courier. Optional.')}</Body>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {TIPS.map((c) => (
            <Chip key={c} label={c ? price(c) : t('No tip')} selected={customTip === null && d.tipCents === c} onPress={() => { setCustomTip(null); draft.set({ tipCents: c }); }} />
          ))}
          <Chip label={t('Other')} selected={customTip !== null} onPress={() => setCustomTip('')} />
        </View>
        {customTip !== null ? (
          <Field value={customTip} keyboardType="decimal-pad" placeholder="10" accessibilityLabel={t('Tip amount')} maxLength={6}
            onChangeText={(v) => { setCustomTip(v); draft.set({ tipCents: Math.min(20_000, toCents(v) ?? 0) }); }} />
        ) : null}
      </Card>

      <Card>
        <Heading>{t('Price')}</Heading>
        {option.lines.map((l) => <MoneyRow key={l.code} label={l.code === 'distance' ? `${t(PACKAGE_PRICE_INFO.distance.label)} (${d.quote!.distanceKm.toLocaleString(locale())} km)` : t(PACKAGE_PRICE_INFO[l.code].label)} amount={price(l.amount_cents)} />)}
        {option.taxes.map((x) => <MoneyRow key={x.name} label={`${t(x.name)} (${Number(x.rate)}%)`} amount={price(x.amount_cents)} />)}
        {d.tipCents ? <MoneyRow label={t('Tip')} amount={price(d.tipCents)} /> : null}
        <View style={{ height: 1, backgroundColor: UI.line, marginVertical: 4 }} />
        <MoneyRow label={t('Total')} amount={price(sum.total)} bold />
        {sum.held > sum.total ? (
          <Body muted>{t('We hold {extra} more in case the package has to come back. It is released as soon as the package is delivered.', { extra: price(sum.held - sum.total) })}</Body>
        ) : null}
      </Card>

      <SectionLabel>{t('Payment')}</SectionLabel>
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Icon name="card-outline" color={UI.forest} />
          <View style={{ flex: 1 }}><Body>{t('Card or Google Pay. You choose on the next screen. Never pay a courier in cash.')}</Body></View>
        </View>
        {orgs.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip icon="person-outline" label={t('Personal')} selected={d.forOrg === null} onPress={() => draft.set({ forOrg: null })} />
            {orgs.map((o) => <Chip key={o.id} icon="business-outline" label={o.legal_name} selected={d.forOrg === o.id} onPress={() => draft.set({ forOrg: o.id })} />)}
          </View>
        ) : null}
      </Card>

      <Card style={{ gap: 14 }}>
        <Heading>{t('Before you send')}</Heading>
        <Point icon="cube-outline" title={t('Pack it well')} text={t('Sealed, ready, and worth {amount} or less.', { amount: price(config?.maxValueCents ?? d.quote.maxValueCents) })} />
        <Point icon="ban-outline" title={t('Not allowed')} text={PROHIBITED_ITEMS.slice(0, 3).map((x) => t(x.label)).join('. ') + '…'} />
        <Point icon="return-down-back-outline" title={t("If it can't be delivered")} text={t('The courier waits {n} minutes and tries to reach the person. Then the package comes back to the pickup address, and the trip back costs {amount} plus tax.', { n: config?.waitMinutes ?? 5, amount: price(option.returnFeeCents) })} />
        <Point icon="shield-outline" title={t('No insurance included')} text={t('Eze-Tech does not insure packages. If something goes wrong, report it in the app within 14 days and we will look into it.')} />
        <Button label={t('Read all the package rules')} variant="secondary" onPress={() => router.push('/send/rules')} />
      </Card>
      <Choice multi label={t('I accept the package rules')} detail={t('Nothing in my package is on the "not allowed" list')} selected={d.agreed} onPress={() => draft.set({ agreed: !d.agreed })} />
    </Page>
  );
}

function Point({ icon, title, text }: { icon: IconName; title: string; text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <Icon name={icon} color={UI.forest} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{title}</Text>
        <Body muted>{text}</Body>
      </View>
    </View>
  );
}
