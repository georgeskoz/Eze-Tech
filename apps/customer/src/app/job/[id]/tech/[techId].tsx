import type { TechnicianPublicProfile } from '@eze/client';
import { i18n, t } from '@eze/client';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Avatar, Badge, Body, Button, Card, Icon, Page, Stars, Subtitle, UI } from '@/lib/ui';

/** A technician's profile before hiring: intro, rating, jobs done, skills and recent reviews (the old "Technician Profile"). */
export default function TechnicianProfileScreen() {
  const { id, techId } = useLocalSearchParams<{ id: string; techId: string }>();
  const [p, setP] = useState<TechnicianPublicProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.jobs.technician(id, techId).then(setP).catch((e) => setError((e as Error).message));
  }, [id, techId]);

  async function hire() {
    setBusy(true);
    try {
      await api.jobs.pick(id, techId);
      router.back();
    } catch (e) {
      Alert.alert(t('Not available'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <Page header><Body muted>{error}</Body></Page>;
  if (!p) return <Page header><ActivityIndicator color={UI.green} /></Page>;
  const since = new Date(p.member_since).toLocaleDateString(i18n.get() === 'fr' ? 'fr-CA' : 'en-CA', { month: 'long', year: 'numeric' });
  const canHire = p.etaMinutes !== undefined;

  return (
    <Page header footer={canHire ? <Button label={t('Hire {name}', { name: p.name ?? t('this technician') })} variant="green" icon="flash-outline" busy={busy} onPress={hire} /> : undefined}>
      <Stack.Screen options={{ title: p.name ?? t('Technician') }} />
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Avatar name={p.name} uri={p.avatar_url} size={88} />
        <Text style={{ fontSize: 24, fontWeight: '800', color: UI.ink }}>{p.name ?? t('Technician')}</Text>
        <Stars avg={p.rating_avg} count={p.rating_count} />
        {p.matchScore != null && <Badge label={t('{n}% match', { n: p.matchScore })} tone="green" />}
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Card style={{ flex: 1, alignItems: 'center' }}>
          <Icon name="briefcase-outline" color={UI.greenDark} />
          <Text style={{ fontSize: 20, fontWeight: '800' }}>{p.jobs_completed}</Text>
          <Body muted>{t('jobs done')}</Body>
        </Card>
        {p.etaMinutes != null && (
          <Card style={{ flex: 1, alignItems: 'center' }}>
            <Icon name="time-outline" color={UI.greenDark} />
            <Text style={{ fontSize: 20, fontWeight: '800' }}>{p.distanceKm == null ? t('Remote') : t('{n} min', { n: p.etaMinutes })}</Text>
            <Body muted>{p.distanceKm == null ? t('connects online') : `${p.distanceKm} km`}</Body>
          </Card>
        )}
      </View>
      <Body muted center>{t('On Eze Tech since {date}', { date: since })}</Body>
      {p.bio ? (
        <>
          <Subtitle>{t('About')}</Subtitle>
          <Body>{p.bio}</Body>
        </>
      ) : null}
      {p.skills.length > 0 && (
        <>
          <Subtitle>{t('Skills')}</Subtitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {p.skills.map((s) => <Badge key={s.name} label={s.name} tone={s.proficiency >= 4 ? 'green' : 'muted'} />)}
          </View>
        </>
      )}
      <Subtitle>{t('Reviews')}</Subtitle>
      {p.reviews.length === 0 && <Body muted>{t('No reviews yet.')}</Body>}
      {p.reviews.map((r, i) => (
        <Card key={i}>
          <Stars avg={r.rating} />
          {r.comment ? <Body>{r.comment}</Body> : null}
        </Card>
      ))}
    </Page>
  );
}
