import type { PayoutStatus } from '@eze/client';
import { formatPrice, t } from '@eze/client';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Icon, MoneyRow, Page, TopBar, UI } from '@/lib/ui';

/** A $99 job, to show how the 70% share works. */
const EXAMPLE = 9900;

/**
 * Getting paid: the technician sets up their payout account on Stripe's own secure page (bank account and identity
 * are entered there, never in this app). Their 70% of each paid job is sent there; Stripe pays it to their bank.
 * Stripe's pages open in the phone's browser (Stripe does not allow them inside an app).
 */
export default function Payouts() {
  const [status, setStatus] = useState<PayoutStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => api.technician.payouts().then(setStatus).catch((e) => Alert.alert(t('Something went wrong'), e.message)), []);
  useFocusEffect(useCallback(() => void load(), [load]));
  // Coming back from Stripe's page in the browser: check again.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void load());
    return () => sub.remove();
  }, [load]);

  async function open(key: string, get: () => Promise<{ url: string }>) {
    setBusy(key);
    try {
      const { url } = await get();
      await Linking.openURL(url);
    } catch (e) {
      Alert.alert(t('Something went wrong'), (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const setup = () =>
    Alert.alert(t('Where do you live?'), t('Your payout account is set up in the country where you live and pay taxes.'), [
      { text: t('Canada'), onPress: () => void open('setup', () => api.technician.payoutSetup('CA')) },
      { text: t('United States'), onPress: () => void open('setup', () => api.technician.payoutSetup('US')) },
      { text: t('Cancel'), style: 'cancel' },
    ]);

  const example = (label: string, cents: number, bold?: boolean) => <MoneyRow label={label} amount={cents < 0 ? `−${formatPrice(-cents)}` : formatPrice(cents)} bold={bold} />;
  const steps = [
    { title: t('Confirm who you are'), text: t('Photo ID, checked by Stripe') },
    { title: t('Add your bank account'), text: t('Entered with Stripe, not in this app') },
    { title: t('Get paid'), text: t('For every job the customer confirmed') },
  ];
  const canOpen = status?.enabled && !status.ready;
  return (
    <Page
      refresh={{ busy: false, run: () => void load() }}
      top={<TopBar title={t('Payouts')} subtitle={t('Getting paid')} />}
      footer={
        status?.enabled ? (
          <>
            {canOpen && (
              <Button label={status.started ? t('Finish payout setup') : t('Set up payouts with Stripe')} busy={busy === 'setup'}
                onPress={() => (status.started ? void open('setup', () => api.technician.payoutSetup('CA')) : setup())} />
            )}
            {status.started && (
              <Button label={t('See my balance and payouts')} variant={status.ready ? 'primary' : 'secondary'} busy={busy === 'dash'}
                onPress={() => void open('dash', () => api.technician.payoutDashboard())} />
            )}
            <Button label={t('Check again')} variant="ghost" onPress={() => void load()} />
          </>
        ) : undefined
      }
    >
      <Card style={{ borderRadius: 20 }}>
        <Text style={{ fontSize: 15, color: UI.muted }}>{t('On a {price} job', { price: formatPrice(EXAMPLE) })}</Text>
        <Text style={{ fontSize: 34, fontWeight: '800', color: UI.forest }}>{t('You get {amount}', { amount: formatPrice(EXAMPLE * 0.7) })}</Text>
        {example(t('Job price, before tax'), EXAMPLE)}
        {example(t('Eze-Tech fee (30%)'), -EXAMPLE * 0.3)}
        <View style={{ height: 1, backgroundColor: UI.line }} />
        {example(t('Paid to you'), EXAMPLE * 0.7, true)}
      </Card>

      {!status ? (
        <Body muted>{t('Loading…')}</Body>
      ) : !status.enabled ? (
        <Card tone="yellow"><Body>{t('Payouts are not switched on yet. We will let you know.')}</Body></Card>
      ) : (
        <>
          {status.ready ? <Card tone="green"><Body>{t('✓ Your payout account is ready.')}</Body></Card>
            : status.started ? <Card tone="yellow"><Body>{t('Stripe needs a few more details before you can be paid.')}</Body></Card> : null}
          {status.waiting_jobs > 0 && (
            <Card tone="yellow"><Body>{t('{amount} from {n} job(s) is waiting for your payout account.', { amount: formatPrice(status.waiting_cents), n: status.waiting_jobs })}</Body></Card>
          )}
          {!status.ready && (
            <Card style={{ borderRadius: 20, gap: 14 }}>
              <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('Set up your payout account')}</Text>
              <Body muted>{t('It takes about 5 minutes. Have a photo ID and your bank details ready.')}</Body>
              {steps.map((x, i) => (
                <View key={x.title} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                  <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: UI.mint, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontWeight: '800', color: UI.forest }}>{i + 1}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{x.title}</Text>
                    <Text style={{ color: UI.muted }}>{x.text}</Text>
                  </View>
                </View>
              ))}
            </Card>
          )}
        </>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name="lock-closed-outline" size={18} color={UI.muted} />
        <Text style={{ flex: 1, color: UI.muted }}>{t('Never upload bank details as a profile document.')}</Text>
      </View>
    </Page>
  );
}
