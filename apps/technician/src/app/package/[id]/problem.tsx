import type { CourierPackage } from '@eze/client';
import { locale, PACKAGE_FAIL_INFO, PACKAGE_REFUSE_INFO, t } from '@eze/client';
import { PACKAGE_FAIL_REASONS, PACKAGE_REFUSE_REASONS, type PackageFailReason, type PackageRefuseReason } from '@eze/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Image } from 'react-native';
import { type ProofPhoto, takePackagePhoto } from '@/lib/packagePhoto';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Choice, Field, Hero, Page } from '@/lib/ui';

/** Refuse a package at the pickup, or say why it can't be delivered. */
export default function PackageProblem() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode: 'refuse' | 'fail' }>();
  const refuse = mode === 'refuse';
  const [p, setP] = useState<CourierPackage | null>(null);
  const [reason, setReason] = useState<PackageRefuseReason | PackageFailReason | null>(null);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<ProofPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    api.courier.package(id).then(setP).catch((e) => Alert.alert(t('Error'), (e as Error).message));
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [id]);

  const waiting = !refuse && reason === 'nobody_there' && !!p?.waitUntil && new Date(p.waitUntil).getTime() > now;
  async function send() {
    if (!reason) return;
    setBusy(true);
    try {
      const text = note.trim() || undefined;
      if (refuse) await api.courier.refuse(id, reason as PackageRefuseReason, text);
      else await api.courier.fail(id, { reason: reason as PackageFailReason, note: text, photoPath: photo?.path });
      if (refuse) router.dismissTo('/');
      else router.dismissTo({ pathname: '/package/[id]', params: { id } });
    } catch (e) {
      Alert.alert(t('Could not update the job'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const label = (k: string) => t(refuse ? PACKAGE_REFUSE_INFO[k as PackageRefuseReason].label : PACKAGE_FAIL_INFO[k as PackageFailReason].label);
  return (
    <Page
      header
      footer={
        <>
          {waiting ? <Card tone="yellow"><Body>{t('Please wait until {time} before leaving. Call and message them in the meantime.', { time: new Date(p!.waitUntil!).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) })}</Body></Card> : null}
          <Button
            label={refuse ? t('Refuse the package') : t('Bring it back')}
            variant="danger"
            disabled={!reason || waiting || (reason === 'other' && note.trim().length < 3)}
            busy={busy}
            onPress={() => void send()}
          />
        </>
      }
    >
      <Stack.Screen options={{ title: refuse ? t("I can't take this package") : t("I can't deliver it") }} />
      <Hero
        icon="alert-circle-outline"
        title={t('What is the problem?')}
        subtitle={refuse ? t('The delivery is cancelled and nobody is charged. It does not count against you.') : t('Call and message them first. After this, the package goes back to the pickup address.')}
      />
      {(refuse ? PACKAGE_REFUSE_REASONS : PACKAGE_FAIL_REASONS)
        .filter((k) => refuse || k !== 'nobody_there' || p?.dropoff.method !== 'leave')
        .map((k) => <Choice key={k} label={label(k)} selected={reason === k} onPress={() => setReason(k)} />)}
      <Field label={reason === 'other' ? t('Please say why') : t('Anything Eze Tech should know (optional)')} value={note} onChangeText={setNote} maxLength={300} multiline />
      {!refuse ? (
        <>
          {photo ? <Image source={{ uri: photo.uri }} style={{ width: 120, height: 120, borderRadius: 14 }} accessibilityLabel={t('Photo')} /> : null}
          <Button label={photo ? t('Take it again') : t('Take photo')} variant="secondary" icon="camera-outline" onPress={() => void takePackagePhoto().then((f) => f && setPhoto(f)).catch((e) => Alert.alert(t('Photo'), (e as Error).message))} />
        </>
      ) : null}
    </Page>
  );
}
