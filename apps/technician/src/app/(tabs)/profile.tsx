import type { PayoutStatus, TechnicianProfile } from '@eze/client';
import { t } from '@eze/client';
import { router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, View } from 'react-native';
import { LanguagePicker } from '@/lib/i18n';
import { prettyPhone } from '@/lib/phone';
import { unregisterPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { Avatar, Badge, Body, Button, Card, Icon, ListRow, Subtitle, UI } from '@/lib/ui';

const STATUS: Record<string, { label: string; tone: 'green' | 'yellow' | 'danger' | 'muted' }> = {
  pending_review: { label: 'Waiting for approval', tone: 'yellow' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Changes needed', tone: 'danger' },
  suspended: { label: 'Suspended', tone: 'danger' },
};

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
    <ScrollView style={{ flex: 1, backgroundColor: UI.background }} contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 60 }}>

      <Card style={{ alignItems: 'center', gap: 8 }}>
        <Avatar name={profile.full_name} uri={profile.avatar_url} size={76} />
        <Text style={{ fontSize: 22, fontWeight: '800', color: UI.ink }}>{profile.full_name || t('Your name')}</Text>
        {profile.phone ? <Text style={{ color: UI.muted }}>{prettyPhone(profile.phone.startsWith('+') ? profile.phone : `+${profile.phone}`)}</Text> : null}
        <Badge label={notSent ? t('Not sent yet') : t(status.label)} tone={notSent ? 'muted' : status.tone} />
        <View style={{ flexDirection: 'row', gap: 26, marginTop: 6 }}>
          <Stat icon="star" value={profile.rating_avg != null ? profile.rating_avg.toFixed(1) : '—'} label={t('{n} ratings', { n: profile.rating_count })} />
          <Stat icon="checkmark-done" value={String(profile.jobs_completed)} label={t('jobs done')} />
        </View>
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
        <ListRow icon="cube-outline" title={t('Package deliveries')} subtitle={t('Earn more between repairs')} onPress={() => router.push('/deliveries')} />
        <ListRow icon="construct-outline" title={t('Skills')} subtitle={t('{n} skills chosen', { n: profile.skills.length })} onPress={() => edit('skills')} />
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
        <View style={{ padding: 14, backgroundColor: UI.surface }}>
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
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 13, fontWeight: '800', color: UI.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginLeft: 4 }}>{title}</Text>
      <View style={{ borderRadius: UI.radius, overflow: 'hidden', borderWidth: 1, borderColor: UI.line, backgroundColor: UI.line, gap: 1 }}>{children}</View>
    </View>
  );
}

function Stat({ icon, value, label }: { icon: 'star' | 'checkmark-done'; value: string; label: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Icon name={icon} size={18} color={icon === 'star' ? '#D4A800' : UI.greenDark} />
        <Text style={{ fontSize: 20, fontWeight: '800', color: UI.ink }}>{value}</Text>
      </View>
      <Text style={{ color: UI.muted, fontSize: 13 }}>{label}</Text>
    </View>
  );
}
