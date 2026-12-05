import type { SkillCategory, TechnicianProfile } from '@eze/client';
import { BRAND, DOCUMENT_KINDS, t } from '@eze/client';
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { LanguagePicker } from '@/lib/i18n';
import { unregisterPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { Body, Button, Field, Title } from '@/lib/ui';
import { pickAndUploadDocument, removeDocument } from '@/lib/uploadDocument';

const LEVELS = ['', 'Basic', 'Good', 'Expert'];
const STATUS_TEXT: Record<string, string> = {
  pending_review: 'Not approved yet',
  approved: 'Approved: you can go online',
  rejected: 'Changes needed',
  suspended: 'Suspended',
};

/** Technician profile: name, how they work, skills, and documents for review. */
export default function Profile() {
  const [profile, setProfile] = useState<TechnicianProfile | null>(null);
  const [categories, setCategories] = useState<SkillCategory[]>([]);
  const [fullName, setFullName] = useState('');
  const [bio, setBio] = useState('');
  const [onsite, setOnsite] = useState(true);
  const [remote, setRemote] = useState(false);
  const [radius, setRadius] = useState(25);
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [p, c] = await Promise.all([api.technician.profile(), api.skills()]);
    setProfile(p);
    setCategories(c);
    setFullName(p.full_name ?? '');
    setBio(p.bio ?? '');
    setOnsite(p.offers_onsite);
    setRemote(p.offers_remote);
    setRadius(p.service_radius_km);
    setLevels(Object.fromEntries(p.skills.map((s) => [s.skill_id, s.proficiency])));
  }, []);
  useEffect(() => {
    load().catch((e) => Alert.alert(t('Could not load your profile'), e.message));
  }, [load]);

  async function run(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key);
    try {
      await fn();
      await load();
      if (done) Alert.alert(t(done));
    } catch (e) {
      Alert.alert(t('Something went wrong'), (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    api.technician.saveProfile({
      fullName: fullName.trim(),
      bio: bio.trim() || undefined,
      offersOnsite: onsite,
      offersRemote: remote,
      serviceRadiusKm: radius,
      skills: Object.entries(levels).filter(([, l]) => l > 0).map(([skillId, proficiency]) => ({ skillId, proficiency })),
    });

  // Tap a skill to cycle: not selected -> Good -> Expert -> Basic -> not selected.
  const cycle = (id: string) => setLevels((l) => ({ ...l, [id]: [2, 3, 1, 0][[0, 2, 3, 1].indexOf(l[id] ?? 0)] ?? 0 }));

  if (!profile) return <View style={{ flex: 1, backgroundColor: BRAND.background }} />;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: BRAND.background }} contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 60 }}>
      <Stack.Screen options={{ title: t('My profile') }} />
      <View style={{ backgroundColor: profile.status === 'approved' ? '#E6F2E4' : BRAND.surface, borderRadius: 14, padding: 14, gap: 4 }}>
        <Text style={{ fontWeight: '700' }}>{STATUS_TEXT[profile.status] ? t(STATUS_TEXT[profile.status]!) : profile.status}</Text>
        {profile.review_note ? <Body>{t('Note from Eze Tech: {note}', { note: profile.review_note })}</Body> : null}
        {profile.status === 'pending_review' && <Body muted>{profile.submitted_at ? t('Thanks! We are reviewing your profile.') : t('Fill in your profile and send it for review.')}</Body>}
      </View>

      <Title>{t('About you')}</Title>
      <Field placeholder={t('Full legal name')} value={fullName} onChangeText={setFullName} autoComplete="name" />
      <Field placeholder={t('Short bio customers will see (optional)')} value={bio} onChangeText={setBio} multiline maxLength={1000} />

      <Title>{t('How you work')}</Title>
      <Row label={t('On-site visits')} value={onsite} onChange={setOnsite} />
      <Row label={t('Remote support')} value={remote} onChange={setRemote} />
      {onsite && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Body>{t('Travel up to {n} km', { n: radius })}</Body>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Small label="−" onPress={() => setRadius((r) => Math.max(5, r - 5))} />
            <Small label="+" onPress={() => setRadius((r) => Math.min(100, r + 5))} />
          </View>
        </View>
      )}

      <Title>{t('Skills')}</Title>
      <Body muted>{t('Tap a skill to choose your level. Jobs are matched to these skills.')}</Body>
      {categories.map((c) => (
        <View key={c.id} style={{ gap: 6 }}>
          <Text style={{ fontWeight: '700' }}>{c.name}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {c.skills.map((s) => {
              const level = levels[s.id] ?? 0;
              return (
                <Pressable key={s.id} onPress={() => cycle(s.id)} accessibilityRole="button"
                  style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 20, backgroundColor: level ? BRAND.yellow : BRAND.surface, borderWidth: 1, borderColor: '#E5E5E0' }}>
                  <Text>{s.name}{level ? ` · ${t(LEVELS[level]!)}` : ''}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      <Button label={t('Save profile')} busy={busy === 'save'} onPress={() => run('save', save, 'Profile saved')} />

      <Title>{t('Documents')}</Title>
      <Body muted>{t('Photos or PDFs, kept private: only you and the Eze Tech review team can see them. Never upload bank details here.')}</Body>
      <Body muted>{t('Proof you can work in Canada or the USA: passport, citizenship card, permanent resident card, work permit, or green card.')}</Body>
      {profile.missing_documents.length > 0 && (
        <Body>{t('You can send your profile now, but we can only approve you once you add {docs}.', { docs: profile.missing_documents.map((m) => t(m)).join(t(' and ')) })}</Body>
      )}
      {profile.documents.map((d) => (
        <View key={d.id} style={{ backgroundColor: BRAND.surface, borderRadius: 12, padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '600' }}>{t(DOCUMENT_KINDS.find((k) => k.kind === d.kind)?.label ?? d.kind).replace(t(' (required)'), '')}</Text>
            <Text style={{ color: d.status === 'accepted' ? BRAND.green : d.status === 'rejected' ? BRAND.danger : BRAND.muted }}>
              {d.status === 'accepted' ? t('Accepted') : d.status === 'rejected' ? t('Rejected') : t('Waiting for review')}{d.file_name ? ` · ${d.file_name}` : ''}
            </Text>
          </View>
          {d.status !== 'accepted' && <Small label={t('Remove')} onPress={() => run(`rm-${d.id}`, () => removeDocument(d.id))} />}
        </View>
      ))}
      {DOCUMENT_KINDS.map((k) => (
        <Button key={k.kind} label={t('Add: {doc}', { doc: t(k.label) })} variant="secondary" busy={busy === k.kind}
          onPress={() => run(k.kind, () => pickAndUploadDocument(k.kind))} />
      ))}

      {profile.status !== 'approved' && profile.status !== 'suspended' && (
        <Button label={profile.submitted_at && profile.status === 'pending_review' ? t('Send again for review') : t('Send for review')} busy={busy === 'submit'}
          onPress={() => run('submit', async () => { await save(); await api.technician.submitForReview(); }, 'Sent! We will let you know once you are approved.')} />
      )}
      <Title>{t('Getting paid')}</Title>
      <Button label={t('Payouts')} variant="secondary" onPress={() => router.push('/payouts')} />
      <Title>{t('Language')}</Title>
      <LanguagePicker />
      <Title>{t('Account')}</Title>
      <Button
        label={t('Delete my account')}
        variant="danger"
        busy={busy === 'delete'}
        onPress={() =>
          Alert.alert(
            t('Delete your account?'),
            t('Your profile, skills, documents and contact details are erased and you are signed out. Past jobs and earnings records are kept without your name because tax law requires it. This cannot be undone.'),
            [
              { text: t('Keep my account'), style: 'cancel' },
              {
                text: t('Delete'),
                style: 'destructive',
                onPress: async () => {
                  setBusy('delete');
                  try {
                    await unregisterPush();
                    await api.me.deleteAccount();
                    await supabase.auth.signOut();
                  } catch (e) {
                    Alert.alert(t('Something went wrong'), (e as Error).message);
                    setBusy(null);
                  }
                },
              },
            ],
          )
        }
      />
    </ScrollView>
  );
}

function Row({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Body>{label}</Body>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: BRAND.green }} />
    </View>
  );
}

function Small({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10, backgroundColor: BRAND.surface, borderWidth: 1, borderColor: '#E5E5E0' }}>
      <Text style={{ fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}
