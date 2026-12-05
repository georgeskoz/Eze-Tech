import { useState } from 'react';
import { Alert } from 'react-native';
import { supabase } from '@/lib/supabase';
import { Body, Button, Field, Screen, Title } from '@/lib/ui';
import { t } from '@eze/client';

/** Phone number sign-in with a one-time SMS code (Supabase Auth). */
export default function SignIn() {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function sendCode() {
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ phone, options: { data: { role: 'customer' } } });
    setBusy(false);
    if (error) return Alert.alert(t('Could not send code'), error.message);
    setSent(true);
  }
  async function verify() {
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ phone, token: code, type: 'sms' });
    setBusy(false);
    if (error) Alert.alert(t('Wrong code'), error.message);
  }

  return (
    <Screen>
      <Title>{t('Welcome to Eze Tech')}</Title>
      <Body muted>{t("Enter your mobile number and we'll text you a code.")}</Body>
      <Field value={phone} onChangeText={setPhone} placeholder="+1 514 555 0100" keyboardType="phone-pad" autoComplete="tel" />
      {sent && <Field value={code} onChangeText={setCode} placeholder={t('6-digit code')} keyboardType="number-pad" autoComplete="one-time-code" />}
      {sent ? <Button label={t('Sign in')} onPress={verify} busy={busy} /> : <Button label={t('Send code')} onPress={sendCode} busy={busy} />}
    </Screen>
  );
}
