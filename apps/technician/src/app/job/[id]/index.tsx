import type { TechnicianJobDetail } from '@eze/client';
import { COMPLETION_OUTCOMES, formatPrice, locale, t } from '@eze/client';
import { Redirect, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { ActiveJobCard } from '@/lib/ActiveJobCard';
import { api } from '@/lib/supabase';
import { Badge, Body, Button, Card, Field, Icon, MoneyRow, Page, Stars, Subtitle, UI } from '@/lib/ui';

const ACTIVE = ['accepted', 'en_route', 'arrived', 'in_progress', 'pending_completion'];
const DONE = ['completed', 'paid', 'reviewed'];

/** Rate the customer after the job (old provider "Rating"). Only Eze-Tech staff see it. */
function RateCustomer({ jobId, name, onDone }: { jobId: string; name: string; onDone: () => void }) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      await api.technician.rateCustomer(jobId, stars, comment.trim() || undefined);
      onDone();
    } catch (e) {
      Alert.alert(t('Something went wrong'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('How was it working with {name}?', { name })}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} accessibilityRole="button" accessibilityLabel={t('{n} stars', { n })} onPress={() => setStars(n)} hitSlop={6}>
            <Icon name={n <= stars ? 'star' : 'star-outline'} size={34} color="#E0A800" />
          </Pressable>
        ))}
      </View>
      <Field value={comment} onChangeText={setComment} placeholder={t('Anything Eze Tech should know (optional)')} maxLength={500} multiline style={{ minHeight: 70 }} />
      <Body muted>{t('Only the Eze Tech team sees this. It helps keep the platform safe.')}</Body>
      <Button label={t('Send rating')} disabled={stars === 0} busy={busy} onPress={send} />
    </Card>
  );
}

/** Everything about one job (old "Job view details"): customer, service, what they ticked, notes, place, pay, report. */
export default function JobDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [job, setJob] = useState<TechnicianJobDetail | null>(null);
  const load = useCallback(() => api.technician.job(id).then(setJob).catch((e) => Alert.alert(t('Error'), e.message)), [id]);
  useFocusEffect(useCallback(() => void load(), [load]));

  if (job?.kind === 'package') return <Redirect href={{ pathname: '/package/[id]', params: { id } }} />;
  if (!job) return <Page header><ActivityIndicator color={UI.green} /></Page>;
  const name = job.customer_first_name || t('the customer');
  const outcome = COMPLETION_OUTCOMES.find((o) => o.value === job.completion_outcome);
  const when = (s: string | null) => (s ? new Date(s).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  return (
    <Page header>
      <Stack.Screen options={{ title: t('Job details') }} />
      {ACTIVE.includes(job.status) && <ActiveJobCard job={job} detail onChange={() => void load()} />}

      <Card>
        <Text style={{ fontSize: 20, fontWeight: '800', color: UI.ink }}>{job.title}</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Badge label={job.delivery_mode === 'remote' ? t('Remote support') : t('On-site visit')} tone="green" />
          <Badge label={when(job.accepted_at ?? job.created_at)} />
        </View>
        {job.issues.length > 0 && (
          <View style={{ gap: 6 }}>
            <Text style={{ fontWeight: '700', color: UI.ink }}>{t('What the customer ticked')}</Text>
            {job.issues.map((i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Icon name="checkmark-circle" size={18} color={UI.greenDark} />
                <Text style={{ flex: 1, color: UI.ink }}>{i}</Text>
              </View>
            ))}
          </View>
        )}
        {job.description ? (
          <>
            <Text style={{ fontWeight: '700', color: UI.ink }}>{t('Notes from the customer')}</Text>
            <Body>{job.description}</Body>
          </>
        ) : null}
        {job.ai_summary ? <Body muted>{t('AI summary: {text}', { text: job.ai_summary })}</Body> : null}
      </Card>

      <Subtitle>{t('Customer')}</Subtitle>
      <Card>
        <Text style={{ fontSize: 17, fontWeight: '700', color: UI.ink }}>{job.business_name ? t('{name} at {business}', { name, business: job.business_name }) : name}</Text>
        <Body muted>{t('{n} jobs done on Eze Tech', { n: job.customer_jobs })}</Body>
        {job.customer_rating != null && <Stars avg={job.customer_rating} />}
        {job.delivery_mode === 'onsite' && job.address_text ? <Body>{job.address_text}</Body> : null}
      </Card>

      <Subtitle>{t('Your pay')}</Subtitle>
      <Card>
        <MoneyRow label={t('You earn (70% before tax)')} amount={formatPrice(job.payout_cents, job.currency)} bold />
        {DONE.includes(job.status) && (
          <Body muted>{job.transfer_status === 'done' ? t('Sent to your payout account.') : t('Waiting for payout.')}</Body>
        )}
      </Card>

      {outcome && (
        <>
          <Subtitle>{t('Your report')}</Subtitle>
          <Card tone="green">
            <Text style={{ fontWeight: '800', color: UI.ink }}>{t(outcome.label)}</Text>
            {job.completion_notes ? <Body>{job.completion_notes}</Body> : null}
          </Card>
        </>
      )}

      {DONE.includes(job.status) && job.customer_rating_of_me != null && (
        <>
          <Subtitle>{t("Customer's rating")}</Subtitle>
          <Stars avg={job.customer_rating_of_me} />
        </>
      )}
      {DONE.includes(job.status) && job.my_rating_of_customer == null && <RateCustomer jobId={job.id} name={name} onDone={() => void load()} />}
      {job.my_rating_of_customer != null && <Body muted>{t('You rated this customer {n} out of 5.', { n: job.my_rating_of_customer })}</Body>}
    </Page>
  );
}
