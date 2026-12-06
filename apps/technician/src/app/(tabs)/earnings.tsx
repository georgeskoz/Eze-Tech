import type { TechnicianJobRow, TechnicianStats } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Chip, Icon, UI } from '@/lib/ui';

/**
 * Earnings (old "My transactions"): Waiting = done jobs whose 70% share hasn't reached the payout account yet;
 * Paid = sent to the payout account through Stripe. Bank details are set up on Stripe's page (Payouts), never here.
 */
export default function Earnings() {
  const [tab, setTab] = useState<'waiting' | 'paid'>('waiting');
  const [rows, setRows] = useState<TechnicianJobRow[]>([]);
  const [stats, setStats] = useState<TechnicianStats | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, s] = await Promise.all([api.technician.jobs('done'), api.technician.stats()]);
      setRows(r);
      setStats(s);
    } catch {
      // keep what we have
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => void load(), [load]));

  const cur = stats?.currency ?? 'cad';
  const shown = rows.filter((r) => (tab === 'paid' ? r.transfer_status === 'done' : r.transfer_status !== 'done'));
  const total = tab === 'paid' ? stats?.paid_cents ?? 0 : stats?.waiting_cents ?? 0;
  return (
    <ScrollView style={{ backgroundColor: UI.background }} contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label={t('Waiting')} selected={tab === 'waiting'} onPress={() => setTab('waiting')} />
        <Chip label={t('Paid')} selected={tab === 'paid'} onPress={() => setTab('paid')} />
      </View>
      <Card tone={tab === 'paid' ? 'green' : 'yellow'} style={{ alignItems: 'center' }}>
        <Text style={{ color: UI.muted, fontWeight: '700' }}>{tab === 'paid' ? t('Total paid to you') : t('Waiting for payout')}</Text>
        <Text style={{ fontSize: 34, fontWeight: '800', color: UI.ink }}>{formatPrice(total, cur)}</Text>
        <Body muted center>{t('Your share is 70% of each job before tax.')}</Body>
      </Card>
      {shown.length === 0 && <Body muted center>{tab === 'paid' ? t('Nothing paid yet.') : t('Nothing waiting.')}</Body>}
      {shown.map((j) => (
        <Pressable key={j.id} onPress={() => router.push({ pathname: '/job/[id]', params: { id: j.id } })} style={{ backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1, borderColor: UI.line, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Icon name={tab === 'paid' ? 'cash-outline' : 'hourglass-outline'} color={UI.greenDark} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{j.title}</Text>
            <Text style={{ color: UI.muted }}>{j.completed_at ? new Date(j.completed_at).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</Text>
          </View>
          <Text style={{ fontSize: 16, fontWeight: '800', color: UI.ink }}>{formatPrice(j.payout_cents, j.currency)}</Text>
        </Pressable>
      ))}
      <Button label={t('Payout account (bank)')} variant="secondary" icon="card-outline" onPress={() => router.push('/payouts')} />
    </ScrollView>
  );
}
