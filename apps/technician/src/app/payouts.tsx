import type { PayoutStatus } from '@eze/client';
import { formatPrice, t } from '@eze/client';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Screen, Title } from '@/lib/ui';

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

  return (
    <Screen>
      <Stack.Screen options={{ title: t('Payouts') }} />
      <View style={{ gap: 12 }}>
        <Title>{t('Getting paid')}</Title>
        <Body muted>{t('You keep 70% of the price of every job (before tax). It is sent to your bank account through Stripe once the customer confirms the job is done.')}</Body>
        {!status ? (
          <Body muted>{t('Loading…')}</Body>
        ) : !status.enabled ? (
          <Body muted>{t('Payouts are not switched on yet. We will let you know.')}</Body>
        ) : (
          <>
            {status.ready ? (
              <Body>{t('✓ Your payout account is ready.')}</Body>
            ) : status.started ? (
              <Body>{t('Stripe needs a few more details before you can be paid.')}</Body>
            ) : (
              <Body>{t('Set up your payout account to receive your earnings. It takes about 5 minutes; have a photo ID and your bank details ready.')}</Body>
            )}
            {status.waiting_jobs > 0 && (
              <Body>{t('{amount} from {n} job(s) is waiting for your payout account.', { amount: formatPrice(status.waiting_cents), n: status.waiting_jobs })}</Body>
            )}
            {!status.ready && (
              <Button label={status.started ? t('Finish payout setup') : t('Set up payouts')} busy={busy === 'setup'}
                onPress={() => (status.started ? void open('setup', () => api.technician.payoutSetup('CA')) : setup())} />
            )}
            {status.started && (
              <Button label={t('See my balance and payouts')} variant="secondary" busy={busy === 'dash'}
                onPress={() => void open('dash', () => api.technician.payoutDashboard())} />
            )}
            <Button label={t('Check again')} variant="secondary" onPress={() => void load()} />
          </>
        )}
      </View>
    </Screen>
  );
}
