import type { LegalDocument } from '@eze/client';
import { BRAND, i18n, t } from '@eze/client';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, Switch, Text, View } from 'react-native';
import { unregisterPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { Body, Button, Screen, Title } from '@/lib/ui';

const AUDIENCE = 'customer' as const;

/** Terms of service and privacy policy. Must be accepted before using the app; acceptance is recorded with the version. */
export default function Terms() {
  const [docs, setDocs] = useState<LegalDocument[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.legal.current(AUDIENCE, i18n.get()).then(setDocs).catch((e) => Alert.alert(t('Could not load the terms'), e.message));
  }, []);

  async function accept() {
    setBusy(true);
    try {
      await api.legal.accept(docs.map((d) => d.id));
      router.replace('/');
    } catch (e) {
      Alert.alert(t('Could not save'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: t('Terms & privacy'), headerBackVisible: false }} />
      <Title>{t('Before you start')}</Title>
      <Body muted>{t('Please read and accept these documents.')}</Body>
      {docs.map((d) => (
        <Pressable key={d.id} onPress={() => d.url && Linking.openURL(d.url)} style={{ backgroundColor: BRAND.surface, borderRadius: 12, padding: 14 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: BRAND.green }}>{d.title}</Text>
          <Text style={{ color: BRAND.muted }}>{t('Version {version} · tap to read', { version: d.version })}</Text>
        </Pressable>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Switch value={agreed} onValueChange={setAgreed} accessibilityLabel={t('I agree')} />
        <View style={{ flex: 1 }}><Body>{t('I have read and agree to the documents above.')}</Body></View>
      </View>
      <Button label={t('Accept and continue')} onPress={() => (agreed ? accept() : Alert.alert(t('Please confirm'), t('Turn on "I agree" to continue.')))} busy={busy} />
      <Button label={t('Sign out')} variant="secondary" onPress={() => void unregisterPush().then(() => supabase.auth.signOut())} />
    </Screen>
  );
}
