import type { TechnicianJobRow } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Badge, Chip, Hero, UI } from '@/lib/ui';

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
const PACKAGE_TEXT: Record<string, string> = { en_route: 'Going to the pickup', arrived: 'At the pickup', in_progress: 'Package on board', completed: 'Finished' };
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
    <ScrollView style={{ backgroundColor: UI.background }} contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load(view)} />}>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Chip label={t('Active')} selected={view === 'active'} onPress={() => setView('active')} />
        <Chip label={t('Done')} selected={view === 'done'} onPress={() => setView('done')} />
        <Chip label={t('Cancelled')} selected={view === 'cancelled'} onPress={() => setView('cancelled')} />
      </View>
      {rows && rows.length === 0 && (
        <Hero icon="briefcase-outline" title={view === 'active' ? t('No job in progress') : view === 'done' ? t('No finished jobs yet.') : t('No cancelled jobs')} subtitle={view === 'active' ? t('Go online on Home to start receiving requests.') : undefined} />
      )}
      {(rows ?? []).map((j) => (
        <Pressable
          key={j.id}
          accessibilityRole="button"
          onPress={() => router.push(j.kind === 'package' ? { pathname: '/package/[id]', params: { id: j.id } } : { pathname: '/job/[id]', params: { id: j.id } })}
          style={({ pressed }) => ({ backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1, borderColor: UI.line, padding: 16, gap: 8, opacity: pressed ? 0.85 : 1 })}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
            <Text style={{ flex: 1, fontSize: 17, fontWeight: '800', color: UI.ink }}>{j.kind === 'package' ? t('Package delivery') : j.title}</Text>
            <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{formatPrice(j.payout_cents, j.currency)}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Badge label={t((j.kind === 'package' ? PACKAGE_TEXT[j.status] : undefined) ?? SHORT_TEXT[j.status] ?? j.status)} tone={view === 'cancelled' ? 'muted' : view === 'active' ? 'yellow' : 'green'} />
            <Text style={{ color: UI.muted }}>
              {date(j.completed_at ?? j.created_at)} · {j.kind === 'package' ? t('Package') : j.delivery_mode === 'remote' ? t('Remote') : t('On site')}
              {j.customer_first_name ? ` · ${j.customer_first_name}` : ''}
            </Text>
            {j.rating != null && <Text style={{ color: '#E0A800' }}>{'★'.repeat(j.rating)}</Text>}
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}
