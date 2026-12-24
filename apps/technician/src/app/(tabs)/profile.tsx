import type { PayoutStatus, TechnicianProfile } from '@eze/client';
import { t } from '@eze/client';
import { router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { LanguagePicker } from '@/lib/i18n';
import { prettyPhone } from '@/lib/phone';
import { unregisterPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { Avatar, Badge, Body, Button, Card, Icon, ListRow, Page, SectionLabel, Subtitle, TopBar, UI } from '@/lib/ui';

const STATUS: Record<string, { label: string; tone: 'green' | 'yellow' | 'danger' | 'muted' }> = {
  pending_review: { label: 'Waiting for approval', tone: 'yellow' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Changes needed', tone: 'danger' },
  suspended: { label: 'Suspended', tone: 'danger' },
};

const LEVEL: Record<number, string> = { 1: 'Basic', 2: 'Good', 3: 'Expert' };

const edit = (step: string) => router.push({ pathname: '/onboarding', params: { step, edit: '1' } });

/** Technician profile hub: status, then one row per part of the profile (each opens that step of the sign-up). */
export default function Profile() {
  const [profile, setProfile] = useState<TechnicianProfile | null>(null);
  const [payouts, setPayouts] = useState<PayoutStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      api.technician.profile().then(setProfile).catch((e) => Alert.alert(t('Could not load your profile'), e.message));
      api.technician.payouts().then(setPayouts).catch(() => {});
    }, []),
  );

  if (!profile) {
    return (
      <View style={{ flex: 1, backgroundColor: UI.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={UI.green} />
      </View>
    );
  }
  const status = STATUS[profile.status] ?? { label: profile.status, tone: 'muted' as const };
  const notSent = !profile.submitted_at && profile.status === 'pending_review';
  const docsOk = profile.missing_documents.length === 0;

  async function submit() {
    setBusy('submit');
    try {
      await api.technician.submitForReview();
      setProfile(await api.technician.profile());
      Alert.alert(t('Sent! We will let you know once you are approved.'));
    } catch (e) {
      Alert.alert(t('Something went wrong'), (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Page tab top={<TopBar title={t('My profile')} back={false} right={<Badge label={notSent ? t('Not sent yet') : t(status.label)} tone={notSent ? 'muted' : status.tone} />} />}>
      <Card style={{ borderRadius: 20, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Avatar name={profile.full_name} uri={profile.avatar_url} size={66} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: UI.ink }}>{profile.full_name || t('Your name')}</Text>
            <Text style={{ fontSize: 15, color: UI.muted }}>
              <Text style={{ color: '#E0A800' }}>★ </Text>
              {profile.rating_avg != null ? profile.rating_avg.toFixed(1) : '—'} · {profile.jobs_completed} {t('jobs done')}
            </Text>
            {profile.phone ? <Text style={{ color: UI.muted }}>{prettyPhone(profile.phone.startsWith('+') ? profile.phone : `+${profile.phone}`)}</Text> : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Edit')} onPress={() => edit('about')} style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, backgroundColor: UI.mint, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
            <Icon name="pencil-outline" color={UI.forest} />
          </Pressable>
        </View>
        {profile.bio ? <Body>{profile.bio}</Body> : null}
      </Card>

      {profile.status !== 'approved' && (
        <Card tone={profile.status === 'rejected' || profile.status === 'suspended' ? undefined : 'yellow'}>
          <Subtitle>
            {notSent
              ? t('Finish your profile to start getting jobs')
              : profile.status === 'rejected'
                ? t('Your profile needs changes')
                : profile.status === 'suspended'
                  ? t('Your account is suspended')
                  : t('Thanks! We are reviewing your profile.')}
          </Subtitle>
          {profile.review_note ? <Body>{t('Note from Eze Tech: {note}', { note: profile.review_note })}</Body> : null}
          {!docsOk && <Body>{t('To be approved we still need {docs}.', { docs: profile.missing_documents.map((m) => t(m)).join(t(' and ')) })}</Body>}
          {notSent && <Button label={t('Continue sign-up')} onPress={() => router.push('/onboarding')} />}
          {(profile.status === 'rejected' || (!notSent && profile.status === 'pending_review')) && (
            <Button label={t('Send again for review')} variant="secondary" busy={busy === 'submit'} onPress={submit} />
          )}
        </Card>
      )}

      <Section title={t('My profile')}>
        <ListRow icon="person-outline" title={t('About you')} subtitle={profile.avatar_url ? (profile.bio ? profile.bio.slice(0, 60) : t('Photo, name and experience')) : t('Add your selfie')}
          right={!profile.avatar_url ? <Icon name="alert-circle" size={20} color="#B45309" /> : undefined} onPress={() => edit('about')} />
        <ListRow
          icon="home-outline"
          title={t('Address')}
          subtitle={profile.home_city ? `${profile.home_city}, ${profile.home_region_code ?? ''}` : t('Not added yet')}
          onPress={() => edit('address')}
        />
        <ListRow
          icon="navigate-outline"
          title={t('How you work')}
          subtitle={[profile.offers_onsite ? t('On-site, up to {n} km', { n: profile.service_radius_km }) : null, profile.offers_remote ? t('Remote support') : null].filter(Boolean).join(' · ')}
          onPress={() => edit('work')}
        />
        <ListRow
          icon="folder-open-outline"
          title={t('Documents')}
          subtitle={docsOk ? t('{n} files', { n: profile.documents.length }) : t('Required documents missing')}
          right={!docsOk ? <Icon name="alert-circle" size={20} color="#B45309" /> : undefined}
          onPress={() => edit('documents')}
        />
        {profile.home_country_code !== 'US' && (
          <ListRow
            icon="receipt-outline"
            title={t('Sales tax')}
            subtitle={profile.tax_registered ? [profile.gst_hst_number, profile.qst_number].filter(Boolean).join(' · ') : t('Small supplier (not registered)')}
            onPress={() => edit('taxes')}
          />
        )}
      </Section>

      <Card style={{ borderRadius: 20 }}>
        <SectionLabel>{t('Skills')}</SectionLabel>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {profile.skills.map((x) => (
            <View key={x.skill_id} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, backgroundColor: UI.background, borderRadius: 12, paddingVertical: 9, paddingHorizontal: 12 }}>
              <Text style={{ fontWeight: '700', color: UI.ink }}>{x.name}</Text>
              <Text style={{ fontWeight: '700', color: UI.greenDark }}>{t(LEVEL[x.proficiency] ?? 'Good')}</Text>
            </View>
          ))}
          <Pressable accessibilityRole="button" onPress={() => edit('skills')} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38, borderWidth: 1, borderStyle: 'dashed', borderColor: UI.forest, borderRadius: 12, paddingHorizontal: 12, opacity: pressed ? 0.7 : 1 })}>
            <Icon name="add" size={18} color={UI.forest} />
            <Text style={{ fontWeight: '700', color: UI.forest }}>{t('Add or change skills')}</Text>
          </Pressable>
        </View>
      </Card>

      <Section title={t('Getting paid')}>
        <ListRow
          icon="wallet-outline"
          title={t('Payouts')}
          subtitle={payouts?.ready ? t('Ready: payouts go to your bank') : payouts?.started ? t('Almost done: finish on Stripe') : t('Not set up yet')}
          onPress={() => router.push('/payouts')}
        />
        <ListRow icon="mail-outline" title={t('Contact us')} subtitle={t('Questions, problems or ideas')} onPress={() => router.push('/contact')} />
      </Section>

      <Section title={t('Language')}>
        <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
          <LanguagePicker />
        </View>
      </Section>

      <Section title={t('Account')}>
        <ListRow icon="document-text-outline" title={t('Terms and privacy')} onPress={() => router.push('/terms')} />
        <ListRow icon="log-out-outline" title={t('Sign out')} onPress={() => void unregisterPush().then(() => supabase.auth.signOut())} />
        <ListRow
          icon="trash-outline"
          danger
          title={t('Delete my account')}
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
                    try {
                      await unregisterPush();
                      await api.me.deleteAccount();
                      await supabase.auth.signOut();
                    } catch (e) {
                      Alert.alert(t('Something went wrong'), (e as Error).message);
                    }
                  },
                },
              ],
            )
          }
        />
      </Section>
    </Page>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card style={{ borderRadius: 20, paddingHorizontal: 0, paddingBottom: 6, gap: 2, overflow: 'hidden' }}>
      <View style={{ paddingHorizontal: 16 }}><SectionLabel>{title}</SectionLabel></View>
      {children}
    </Card>
  );
}
