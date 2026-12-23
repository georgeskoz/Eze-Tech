import type { TechnicianPublicProfile } from '@eze/client';
import { i18n, t } from '@eze/client';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Avatar, Badge, Body, Button, Card, Page, Stars, TopBar, UI } from '@/lib/ui';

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

  if (error) return <Page top={<TopBar title={t('About your tech')} />}><Body muted>{error}</Body></Page>;
  if (!p) return <Page top={<TopBar title={t('About your tech')} />}><ActivityIndicator color={UI.green} /></Page>;
  const since = new Date(p.member_since).toLocaleDateString(i18n.get() === 'fr' ? 'fr-CA' : 'en-CA', { month: 'long', year: 'numeric' });
  const canHire = p.etaMinutes !== undefined;

  const first = p.name?.trim().split(/\s+/)[0];
  const arrival = p.etaMinutes == null ? null : p.distanceKm == null ? t('Remote support') : t('{n} min away', { n: p.etaMinutes });

  return (
    <Page
      top={<TopBar title={t('About your tech')} subtitle={arrival ?? undefined} />}
      footer={canHire ? <Button label={t('Hire {name}', { name: first ?? t('this technician') })} busy={busy} onPress={hire} /> : undefined}
    >
      <Card>
        <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
          <Avatar name={p.name} uri={p.avatar_url} size={78} soft />
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: UI.ink }}>{p.name ?? t('Technician')}</Text>
            <Stars avg={p.rating_avg} count={p.rating_count} />
            <Text style={{ color: UI.muted, fontSize: 15 }}>
              {t('{n} jobs done', { n: p.jobs_completed })}{p.distanceKm != null ? ` · ${p.distanceKm} km` : ''}
            </Text>
          </View>
        </View>
        {/* Every approved technician passed both checks: approval is refused without them. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Badge label={t('ID checked')} tone="green" />
          <Badge label={t('Background checked')} tone="green" />
          {p.matchScore != null && <Badge label={t('{n}% match', { n: p.matchScore })} />}
        </View>
        {p.bio ? <Body>{p.bio}</Body> : null}
        <Text style={{ color: UI.muted, fontSize: 14 }}>{t('On Eze Tech since {date}', { date: since })}</Text>
      </Card>
      {p.skills.length > 0 && (
        <Card>
          <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('Skills')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {p.skills.map((s) => (
              <View key={s.name} style={{ backgroundColor: UI.background, borderRadius: 10, paddingVertical: 7, paddingHorizontal: 11 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: UI.ink }}>{s.name}{s.proficiency >= 4 ? ` · ${t('Expert')}` : ''}</Text>
              </View>
            ))}
          </View>
        </Card>
      )}
      <Card>
        <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('Reviews')}</Text>
        {p.reviews.length === 0 && <Body muted>{t('No reviews yet.')}</Body>}
        {p.reviews.map((r, i) => (
          <View key={i} style={{ backgroundColor: UI.background, borderRadius: 14, padding: 14, gap: 6 }}>
            <Stars avg={r.rating} />
            {r.comment ? <Body>{r.comment}</Body> : null}
          </View>
        ))}
      </Card>
    </Page>
  );
}
