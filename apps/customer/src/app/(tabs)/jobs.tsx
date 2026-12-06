import type { MyJob } from '@eze/client';
import { formatPrice, i18n, t } from '@eze/client';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { shareInvoice } from '@/lib/invoice';
import { api } from '@/lib/supabase';
import { Badge, Body, Button, Chip, Hero, Icon, UI } from '@/lib/ui';

/** Short status words for the list. */
const SHORT_TEXT: Record<string, string> = {
  searching: 'Finding a technician',
  offered: 'Waiting for reply',
  accepted: 'Accepted',
  en_route: 'On the way',
  arrived: 'Arrived',
  in_progress: 'In progress',
  pending_completion: 'Please confirm',
  completed: 'Complete',
  paid: 'Paid',
  reviewed: 'Paid',
  cancelled: 'Cancelled',
  expired: 'No technician found',
};
const ACTIVE = ['searching', 'offered', 'accepted', 'en_route', 'arrived', 'in_progress', 'pending_completion'];
type View3 = 'active' | 'history' | 'receipts';
type Receipt = Awaited<ReturnType<typeof api.invoices.list>>[number];

/** My jobs: requests in progress, past jobs, and receipts (invoices) to share or print. */
export default function MyJobs() {
  const [view, setView] = useState<View3>('active');
  const [jobs, setJobs] = useState<MyJob[] | null>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [j, r] = await Promise.all([api.jobs.mine(), api.invoices.list().catch(() => [])]);
      setJobs(j);
      setReceipts(r);
    } catch (e) {
      Alert.alert(t('My jobs'), (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => void load(), [load]));

  const date = (s: string) => new Date(s).toLocaleDateString(i18n.get() === 'fr' ? 'fr-CA' : 'en-CA', { day: 'numeric', month: 'short', year: 'numeric' });
  const shown = (jobs ?? []).filter((j) => (view === 'active' ? ACTIVE.includes(j.status) : !ACTIVE.includes(j.status)));
  const tone = (s: string) => (ACTIVE.includes(s) ? (s === 'pending_completion' ? 'yellow' : 'green') : s === 'cancelled' || s === 'expired' ? 'muted' : 'green');

  return (
    <ScrollView style={{ backgroundColor: UI.background }} contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Chip label={t('Active')} selected={view === 'active'} onPress={() => setView('active')} />
        <Chip label={t('History')} selected={view === 'history'} onPress={() => setView('history')} />
        <Chip label={t('Receipts')} selected={view === 'receipts'} onPress={() => setView('receipts')} />
      </View>

      {view !== 'receipts' && jobs && shown.length === 0 && (
        <>
          <Hero icon={view === 'active' ? 'sparkles-outline' : 'time-outline'} title={view === 'active' ? t('Nothing in progress') : t('No past jobs yet')} subtitle={t('Need help with a device? Book a technician in a few taps.')} />
          <Button label={t('Book a technician')} onPress={() => router.navigate('/')} />
        </>
      )}
      {view !== 'receipts' && shown.map((j) => (
        <Pressable
          key={j.id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/job/[id]', params: { id: j.id } })}
          style={({ pressed }) => ({ backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1, borderColor: UI.line, padding: 16, gap: 8, opacity: pressed ? 0.85 : 1 })}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
            <Text style={{ flex: 1, fontSize: 17, fontWeight: '800', color: UI.ink }}>{j.title}</Text>
            <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{formatPrice(j.price_cents, j.currency)}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Badge label={t(SHORT_TEXT[j.status] ?? j.status)} tone={tone(j.status)} />
            <Text style={{ color: UI.muted }}>
              {date(j.created_at)} · {j.delivery_mode === 'remote' ? t('Remote') : t('On site')}
              {j.technician_name ? ` · ${j.technician_name.split(' ')[0]}` : ''}
            </Text>
          </View>
          {['completed', 'paid'].includes(j.status) && !j.has_review && <Body muted>{t('Tap to rate your technician')}</Body>}
        </Pressable>
      ))}

      {view === 'receipts' && receipts.length === 0 && <Hero icon="document-text-outline" title={t('No receipts yet')} subtitle={t('Your invoice appears here after each job.')} />}
      {view === 'receipts' && receipts.map((r) => (
        <View key={r.id} style={{ backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1, borderColor: UI.line, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Icon name="document-text-outline" color={UI.greenDark} />
          <Pressable style={{ flex: 1, gap: 2 }} onPress={() => router.push({ pathname: '/job/[id]', params: { id: r.job_id } })}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{t('Invoice {number}', { number: r.number })}</Text>
            <Text style={{ color: UI.muted }}>{date(r.issued_at)} · {formatPrice(r.total_cents, r.currency)}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Email or share invoice')} onPress={() => shareInvoice(r.job_id).catch((e) => Alert.alert(t('Invoice'), e.message))} hitSlop={10}>
            <Icon name="share-outline" color={UI.greenDark} />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}
