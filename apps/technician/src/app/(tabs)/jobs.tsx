import type { TechnicianJobRow } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Badge, Hero, Page, Segments, Stat, TopBar, UI } from '@/lib/ui';

const SHORT_TEXT: Record<string, string> = {
  accepted: 'Accepted',
  en_route: 'On your way',
  arrived: 'At the customer',
  in_progress: 'Working',
  pending_completion: 'Waiting for the customer to confirm',
  completed: 'Complete',
  paid: 'Paid',
  reviewed: 'Paid',
  cancelled: 'Cancelled',
  expired: 'Expired',
};
type View3 = 'active' | 'done' | 'cancelled';

/** My jobs (old "My jobs"): in progress, done, cancelled. Tap a job for all its details. */
export default function Jobs() {
  const [view, setView] = useState<View3>('active');
  const [rows, setRows] = useState<TechnicianJobRow[] | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (v: View3) => {
    setLoading(true);
    try {
      setRows(await api.technician.jobs(v));
    } catch (e) {
      Alert.alert(t('My jobs'), (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => void load(view), [load, view]));

  const date = (s: string | null) => (s ? new Date(s).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) : '');
  return (
    <Page tab refresh={{ busy: loading, run: () => void load(view) }} top={<TopBar title={t('My jobs')} back={false} />}>
      <Segments value={view} onChange={setView} options={[{ value: 'active', text: t('Active') }, { value: 'done', text: t('Done') }, { value: 'cancelled', text: t('Cancelled') }]} />
      {rows && rows.length === 0 && (
        <Hero icon="briefcase-outline" title={view === 'active' ? t('No job in progress') : view === 'done' ? t('No finished jobs yet.') : t('No cancelled jobs')} subtitle={view === 'active' ? t('Go online on Home to start receiving requests.') : undefined} />
      )}
      {(rows ?? []).map((j) => (
        <Pressable
          key={j.id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/job/[id]', params: { id: j.id } })}
          style={({ pressed }) => ({ backgroundColor: UI.surface, borderRadius: 20, borderWidth: 1, borderColor: UI.line, padding: 16, gap: 10, opacity: pressed ? 0.85 : 1 })}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
            <Text style={{ flex: 1, fontSize: 17, fontWeight: '800', color: UI.ink }}>{j.title}</Text>
            <View style={{ flexShrink: 1 }}><Badge label={t(SHORT_TEXT[j.status] ?? j.status)} tone={view === 'cancelled' ? 'muted' : view === 'active' ? 'yellow' : 'green'} /></View>
          </View>
          <Text style={{ color: UI.muted }}>
            {j.customer_first_name ?? t('Customer')}
            {j.rating != null ? <Text style={{ color: '#E0A800' }}>{`  ${'★'.repeat(j.rating)}`}</Text> : null}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Stat label={t('Date')} value={date(j.completed_at ?? j.created_at)} />
            <Stat label={t('Visit')} value={j.delivery_mode === 'remote' ? t('Remote') : t('On site')} />
            <Stat label={t('You earn')} value={formatPrice(j.payout_cents, j.currency)} />
          </View>
        </Pressable>
      ))}
    </Page>
  );
}
