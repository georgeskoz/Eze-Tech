import type { MyJob } from '@eze/client';
import { formatPrice, i18n, locale, t } from '@eze/client';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { shareInvoice } from '@/lib/invoice';
import { api } from '@/lib/supabase';
import { Badge, Button, Card, Hero, Icon, Segments, Stat, TopBar, UI } from '@/lib/ui';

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
/** The same for a package: from the courier's side of the trip. */
const PACKAGE_TEXT: Record<string, string> = {
  searching: 'Finding a courier',
  offered: 'Finding a courier',
  en_route: 'Going to the pickup',
  arrived: 'At the pickup',
  in_progress: 'On the way',
  completed: 'Finished',
  expired: 'No courier found',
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
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: UI.background }}>
    <TopBar title={t('My jobs')} back={false} />
    <View style={{ paddingHorizontal: 22, paddingBottom: 6 }}>
      <Segments
        value={view}
        onChange={setView}
        options={[{ value: 'active', text: t('Active') }, { value: 'history', text: t('History') }, { value: 'receipts', text: t('Receipts') }]}
      />
    </View>
    <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 10, gap: 14, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      {view !== 'receipts' && jobs && shown.length === 0 && (
        <>
          <Hero icon={view === 'active' ? 'sparkles-outline' : 'time-outline'} title={view === 'active' ? t('Nothing in progress') : t('No past jobs yet')} subtitle={t('Need help with a device? Book a technician in a few taps.')} />
          <Button label={t('Book a technician')} onPress={() => router.navigate('/')} />
        </>
      )}
      {view !== 'receipts' && shown.map((j) => {
        const pack = j.kind === 'package';
        const open = () => router.push(pack ? { pathname: '/package/[id]', params: { id: j.id } } : { pathname: '/job/[id]', params: { id: j.id } });
        const rate = ['completed', 'paid'].includes(j.status) && !j.has_review;
        const first = j.technician_name?.split(' ')[0];
        return (
          <Pressable key={j.id} accessibilityRole="button" onPress={open} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                <Text style={{ flex: 1, fontSize: 18, fontWeight: '800', color: UI.ink }}>{pack ? t('Package delivery') : j.title}</Text>
                <Badge label={t((pack ? PACKAGE_TEXT[j.status] : undefined) ?? SHORT_TEXT[j.status] ?? j.status)} tone={j.status === 'expired' ? 'danger' : tone(j.status)} />
              </View>
              <Text style={{ fontSize: 15, color: UI.muted }}>
                {pack ? t('To {address}', { address: j.dropoff_address ?? '' }) : j.delivery_mode === 'remote' ? t('Remote support') : t('On-site visit')}{first ? ` · ${first}` : ''}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Stat label={t('Date')} value={new Date(j.created_at).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })} />
                <Stat label={t('Booked at')} value={new Date(j.created_at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })} />
                <Stat label={t('Price')} value={formatPrice(j.price_cents, j.currency)} />
              </View>
              {j.status === 'pending_completion' && <Button label={t('Confirm the job is done')} onPress={open} />}
              {rate && <Button label={first ? t('Rate {name}', { name: first }) : t('Rate your technician')} icon="star-outline" variant="secondary" onPress={open} />}
              {j.status === 'expired' && <Button label={t('Book again')} onPress={() => router.navigate('/')} />}
            </Card>
          </Pressable>
        );
      })}

      {view === 'receipts' && receipts.length === 0 && <Hero icon="document-text-outline" title={t('No receipts yet')} subtitle={t('Your invoice appears here after each job.')} />}
      {view === 'receipts' && receipts.map((r) => (
        <View key={r.id} style={{ backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1, borderColor: UI.line, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: UI.mint, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="document-text-outline" color={UI.forest} />
          </View>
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
    </SafeAreaView>
  );
}
