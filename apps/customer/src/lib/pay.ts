import { formatPrice, t } from '@eze/client';
import { initPaymentSheet, initStripe, presentPaymentSheet } from '@stripe/stripe-react-native';
import { Alert } from 'react-native';
import { api } from '@/lib/supabase';

let stripeKey: string | null = null;

/** Ask the customer to OK the total before the card form opens. */
function confirmTotal(total: number, tax: number, currency: string) {
  return new Promise<boolean>((resolve) =>
    Alert.alert(
      t('Total: {total}', { total: formatPrice(total, currency) }),
      t('Includes {tax} sales tax. Your card is only charged once you confirm the job is done. Cancel before the work starts and nothing is charged.', { tax: formatPrice(tax, currency) }),
      [
        { text: t('Cancel'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('Add card'), onPress: () => resolve(true) },
      ],
    ),
  );
}

/**
 * Holds the job's total (flat price + sales tax) on the customer's card with Stripe's card form.
 * Card only, never cash. Returns true when the hold is in place (or payments are off on a test server).
 */
export async function holdCard(jobId: string, defaults: { email?: string | null; name?: string | null; /** The screen already showed what is held and when it is charged. */ totalShown?: boolean } = {}): Promise<boolean> {
  const prep = await api.jobs.preparePayment(jobId);
  if (!prep.enabled || prep.alreadyAuthorized) return true;
  if (!defaults.totalShown && !(await confirmTotal(prep.total, prep.tax, prep.currency))) return false;
  if (stripeKey !== prep.publishableKey) {
    await initStripe({ publishableKey: prep.publishableKey, urlScheme: 'eze-tech' });
    stripeKey = prep.publishableKey;
  }
  const init = await initPaymentSheet({
    merchantDisplayName: 'Eze-Tech',
    customerId: prep.customerId,
    customerSessionClientSecret: prep.customerSessionClientSecret,
    paymentIntentClientSecret: prep.paymentIntentClientSecret,
    returnURL: 'eze-tech://stripe-redirect',
    defaultBillingDetails: { email: defaults.email ?? undefined, name: defaults.name ?? undefined },
    allowsDelayedPaymentMethods: false,
    // Google Pay on Android (test wallet while Stripe is in test mode). Apple Pay is added once the Apple merchant ID exists.
    googlePay: { merchantCountryCode: prep.currency.toLowerCase() === 'usd' ? 'US' : 'CA', currencyCode: prep.currency.toUpperCase(), testEnv: prep.publishableKey.startsWith('pk_test') },
  });
  if (init.error) throw new Error(init.error.message);
  const shown = await presentPaymentSheet();
  if (shown.error) {
    if (shown.error.code === 'Canceled') return false;
    throw new Error(shown.error.message);
  }
  // Ask the server to confirm with Stripe that the hold went through.
  const { status } = await api.jobs.checkPayment(jobId);
  if (status !== 'authorized' && status !== 'off') throw new Error(t('Your card was not accepted. Please try another card.'));
  return true;
}
