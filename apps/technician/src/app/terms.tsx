import type { LegalDocument } from '@eze/client';
import { i18n, t } from '@eze/client';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { unregisterPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { Body, Button, Card, Icon, type IconName, ListRow, Page, TopBar, UI } from '@/lib/ui';

const AUDIENCE = 'technician' as const;

const IN_SHORT: { icon: IconName; text: string }[] = [
  { icon: 'card-outline', text: 'Customers pay by card in the app. Never accept cash.' },
  { icon: 'wallet-outline', text: 'You keep 70% of the price of every job, before tax.' },
  { icon: 'time-outline', text: 'You choose when you are online. Every technician is approved by our team first.' },
];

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
    <Page
      top={<TopBar title={t('Before you start')} subtitle={t('Terms & privacy')} back={router.canGoBack()} />}
      footer={
        <>
          <Button label={t('Accept and continue')} onPress={accept} busy={busy} disabled={!agreed || docs.length === 0} />
          <Button label={t('Sign out')} variant="ghost" onPress={() => void unregisterPush().then(() => supabase.auth.signOut())} />
        </>
      }
    >
      <Body muted>{t('Please read and accept these documents to use Eze-Tech.')}</Body>
      {docs.map((d) => (
        <Card key={d.id} style={{ padding: 0, borderRadius: 20, overflow: 'hidden' }}>
          <ListRow icon="document-text-outline" title={d.title} subtitle={t('Version {version} · tap to read', { version: d.version })} onPress={() => d.url && Linking.openURL(d.url)} />
        </Card>
      ))}
      <Card style={{ borderRadius: 20 }}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('In short')}</Text>
        {IN_SHORT.map((x) => (
          <View key={x.text} style={{ flexDirection: 'row', gap: 12 }}>
            <Icon name={x.icon} color={UI.green} />
            <View style={{ flex: 1 }}><Body>{t(x.text)}</Body></View>
          </View>
        ))}
      </Card>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} onPress={() => setAgreed(!agreed)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
        <Icon name={agreed ? 'checkbox' : 'square-outline'} size={28} color={agreed ? UI.forest : UI.muted} />
        <View style={{ flex: 1 }}><Body>{t('I have read and agree to the documents above.')}</Body></View>
      </Pressable>
    </Page>
  );
}
