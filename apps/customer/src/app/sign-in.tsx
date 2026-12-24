import { t } from '@eze/client';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, BackHandler, Pressable, Text, TextInput, View } from 'react-native';
import { prettyPhone, toE164 } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { Body, Button, Card, Field, ForestHead, Hero, Icon, Page, TopBar, UI } from '@/lib/ui';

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

  const link = (label: string, onPress: () => void, off = false) => (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={off} style={{ paddingVertical: 10 }}>
      <Text style={{ fontSize: 15, color: off ? UI.muted : UI.forest, fontWeight: off ? '400' : '700' }}>{label}</Text>
    </Pressable>
  );

  if (!sentTo) {
    const leave = () => (router.canGoBack() ? router.back() : router.replace('/welcome'));
    return (
      <Page
        bleed={!signup}
        top={
          signup ? <TopBar title={t('Registration')} subtitle={t('First, your phone')} onBack={leave} />
          : <ForestHead title={t('Welcome back')} subtitle={t('Sign in to book a technician and follow your jobs.')} onBack={leave} />
        }
      >
        {signup ? <Hero icon="call-outline" title={t('Enter your phone number')} subtitle={t("We'll text you a code to confirm it's yours.")} /> : null}
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-end' }}>
          <View accessible accessibilityLabel={t('Country code +1, Canada and USA')} style={{ justifyContent: 'center', minHeight: 54, backgroundColor: UI.surface, borderWidth: 1, borderColor: UI.line, borderRadius: 14, paddingHorizontal: 18 }}>
            <Text style={{ fontSize: 17, fontWeight: '700', color: UI.ink }}>+1</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Field label={t('Mobile number')} value={phone} onChangeText={setPhone} placeholder="613 555 0100" keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" autoFocus={signup} onSubmitEditing={sendCode} style={{ minHeight: 54 }} />
          </View>
        </View>
        <Button label={t('Send code')} onPress={sendCode} busy={busy} disabled={phone.replace(/\D/g, '').length < 10} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
          <Text style={{ fontSize: 15, color: UI.muted }}>{signup ? t('Already have an account?') : t('New to Eze-Tech?')}</Text>
          {link(signup ? t('Sign in') : t('Register'), () => router.replace({ pathname: '/sign-in', params: { mode: signup ? 'signin' : 'signup' } }))}
        </View>
        <Body muted center>{t('Canada and USA numbers. Message and data rates may apply.')}</Body>
      </Page>
    );
  }

  return (
    <Page top={<TopBar title={t('Check your texts')} onBack={() => setSentTo(null)} />}>
      <Body>{t('We sent a 6-digit code to {phone}. Enter it below.', { phone: prettyPhone(sentTo) })}</Body>
      <CodeBoxes
        value={code}
        onChange={(c) => {
          setCode(c);
          if (c.length === 6) void verify(c);
        }}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16 }}>
        {link(wait > 0 ? t('Resend code in {time}', { time: `0:${String(wait).padStart(2, '0')}` }) : t('Resend code'), sendCode, wait > 0 || busy)}
        {link(t('Change number'), () => setSentTo(null))}
      </View>
      <Card style={{ flexDirection: 'row', gap: 14, borderRadius: 20 }}>
        <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: UI.mint, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="lock-closed-outline" color={UI.forest} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{t('No password to remember')}</Text>
          <Text style={{ fontSize: 15, lineHeight: 21, color: UI.muted }}>{t('Each time you sign in, we text you a new code. Never share it with anyone, a technician included.')}</Text>
        </View>
      </Card>
      <Button label={t('Continue')} onPress={() => verify()} busy={busy} disabled={code.length < 6} />
    </Page>
  );
}

/** Six boxes for the code. One see-through text box lies over them, so typing, pasting and the phone's code autofill all work. */
function CodeBoxes({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 9 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {Array.from({ length: 6 }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 66, borderRadius: 16, borderWidth: i === value.length ? 2 : 1, borderColor: i === value.length ? UI.forest : UI.line, backgroundColor: UI.surface, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 28, fontWeight: '800', color: UI.ink }}>{value[i] ?? ''}</Text>
          </View>
        ))}
      </View>
      <TextInput
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        autoFocus
        caretHidden
        accessibilityLabel={t('6-digit code')}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, color: 'transparent', backgroundColor: 'transparent', fontSize: 16 }}
      />
    </View>
  );
}
