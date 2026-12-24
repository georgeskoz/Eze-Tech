import type { TechnicianJobRow, TechnicianStats } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Badge, Body, Button, Card, Page, Segments, TopBar, UI } from '@/lib/ui';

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
    <Page tab refresh={{ busy: loading, run: () => void load() }} top={<TopBar title={t('Earnings')} back={false} />}>
      <Segments value={tab} onChange={setTab} options={[{ value: 'waiting', text: t('Waiting') }, { value: 'paid', text: t('Paid') }]} />
      <Card style={{ borderRadius: 20, gap: 4 }}>
        <Text style={{ fontSize: 15, color: UI.muted }}>{tab === 'paid' ? t('Total paid to you') : t('Waiting for payout')}</Text>
        <Text style={{ fontSize: 40, fontWeight: '800', color: UI.forest }}>{formatPrice(total, cur)}</Text>
        <Text style={{ fontSize: 14, color: UI.muted }}>{t('Your share is 70% of each job before tax.')}</Text>
      </Card>
      {shown.length === 0 && <Body muted center>{tab === 'paid' ? t('Nothing paid yet.') : t('Nothing waiting.')}</Body>}
      {shown.map((j) => (
        <Pressable
          key={j.id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/job/[id]', params: { id: j.id } })}
          style={({ pressed }) => ({ backgroundColor: UI.surface, borderRadius: 20, borderWidth: 1, borderColor: UI.line, padding: 16, gap: 8, opacity: pressed ? 0.85 : 1 })}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
            <Text style={{ flex: 1, fontSize: 17, fontWeight: '700', color: UI.ink }}>{j.title}</Text>
            <Text style={{ fontSize: 18, fontWeight: '800', color: UI.ink }}>{formatPrice(j.payout_cents, j.currency)}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <Text style={{ flex: 1, fontSize: 14, color: UI.muted }}>{j.completed_at ? new Date(j.completed_at).toLocaleString(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}</Text>
            <Badge label={tab === 'paid' ? t('Paid') : t('Waiting')} tone={tab === 'paid' ? 'green' : 'yellow'} />
          </View>
        </Pressable>
      ))}
      <Button label={t('Payout account (bank)')} variant="secondary" icon="card-outline" onPress={() => router.push('/payouts')} />
    </Page>
  );
}
