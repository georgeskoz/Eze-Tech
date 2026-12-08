import { t } from '@eze/client';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, BackHandler, Pressable, Text, TextInput, View } from 'react-native';
import { prettyPhone, toE164 } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { Body, Button, Field, Hero, Icon, Page, UI } from '@/lib/ui';

/** Sign up or sign in with a mobile number and a one-time text code (Supabase Auth + Twilio Verify). */
export default function SignIn() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const signup = mode !== 'signin';
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  // Android's back button on the code screen returns to the phone number instead of leaving.
  useFocusEffect(
    useCallback(() => {
      if (!sentTo) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setSentTo(null);
        return true;
      });
      return () => sub.remove();
    }, [sentTo]),
  );

  async function sendCode() {
    const e164 = toE164(phone);
    if (!e164) return Alert.alert(t('Check your number'), t('Enter a 10-digit mobile number, for example 613 555 0100.'));
    setBusy(true);
    const { error } = await supabase.auth
      .signInWithOtp({ phone: e164, options: { data: { role: 'customer' } } })
      .catch((e: Error) => ({ error: e })); // no internet: show the message instead of a stuck button
    setBusy(false);
    if (error) return Alert.alert(t('Could not send code'), error.message);
    setSentTo(e164);
    setCode('');
    setWait(30);
  }

  async function verify(token = code) {
    if (!sentTo || token.length < 6) return;
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ phone: sentTo, token, type: 'sms' }).catch((e: Error) => ({ error: e }));
    setBusy(false);
    if (error) Alert.alert(t('Wrong code'), t('That code did not work. Check the text message and try again.'));
    // On success the app moves on by itself.
  }

  const back = (
    <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={() => (sentTo ? setSentTo(null) : router.back())} style={{ alignSelf: 'flex-start', padding: 6 }}>
      <Icon name="arrow-back" size={26} />
    </Pressable>
  );

  if (!sentTo) {
    return (
      <Page footer={<Button label={t('Send me a code')} icon="chatbubble-ellipses-outline" onPress={sendCode} busy={busy} disabled={phone.replace(/\D/g, '').length < 10} />}>
        {back}
        <Hero
          icon="phone-portrait-outline"
          title={signup ? t('Create your account') : t('Welcome back')}
          subtitle={t("Enter your mobile number. We'll text you a 6-digit code. No password needed.")}
        />
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <View style={{ backgroundColor: UI.surface, borderWidth: 1, borderColor: UI.line, borderRadius: 14, paddingVertical: 15, paddingHorizontal: 14 }}>
            <Text style={{ fontSize: 17, fontWeight: '700' }}>🇨🇦 +1</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Field value={phone} onChangeText={setPhone} placeholder="613 555 0100" keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" autoFocus
              accessibilityLabel={t('Mobile number')} onSubmitEditing={sendCode} />
          </View>
        </View>
        <Body muted>{t('Canada and USA numbers. Message and data rates may apply.')}</Body>
        {signup && <Body muted>{t('Already used this number with us? Same steps: you will go straight to your account.')}</Body>}
        <Pressable onPress={() => router.replace({ pathname: '/sign-in', params: { mode: signup ? 'signin' : 'signup' } })} style={{ alignSelf: 'center', padding: 8 }}>
          <Text style={{ color: UI.greenDark, fontWeight: '700' }}>{signup ? t('Already have an account? Sign in') : t('New here? Sign up')}</Text>
        </Pressable>
      </Page>
    );
  }

  return (
    <Page footer={<Button label={signup ? t('Create my account') : t('Sign in')} onPress={() => verify()} busy={busy} disabled={code.length < 6} />}>
      {back}
      <Hero icon="chatbubble-ellipses-outline" title={t('Enter the code')} subtitle={t('We sent a 6-digit code to {phone}.', { phone: prettyPhone(sentTo) })} />
      <TextInput
        value={code}
        onChangeText={(v) => {
          const c = v.replace(/\D/g, '').slice(0, 6);
          setCode(c);
          if (c.length === 6) void verify(c);
        }}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        autoFocus
        maxLength={6}
        accessibilityLabel={t('6-digit code')}
        placeholder="••••••"
        placeholderTextColor={UI.line}
        style={{ fontSize: 34, letterSpacing: 14, textAlign: 'center', fontWeight: '800', backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1, borderColor: UI.line, paddingVertical: 16, color: UI.ink }}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Pressable onPress={() => setSentTo(null)} style={{ padding: 8 }}>
          <Text style={{ color: UI.greenDark, fontWeight: '700' }}>{t('Change number')}</Text>
        </Pressable>
        <Pressable onPress={sendCode} disabled={wait > 0 || busy} style={{ padding: 8 }}>
          <Text style={{ color: wait > 0 ? UI.muted : UI.greenDark, fontWeight: '700' }}>{wait > 0 ? t('Resend in {n}s', { n: wait }) : t('Resend code')}</Text>
        </Pressable>
      </View>
    </Page>
  );
}
