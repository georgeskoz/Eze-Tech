import type { TechnicianHistoryItem } from '@eze/client';
import { BRAND, formatPrice, locale, t } from '@eze/client';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Screen, Title } from '@/lib/ui';

/** Finished jobs and earnings (the technician's 70% share, before payout). */
export default function History() {
  const [items, setItems] = useState<TechnicianHistoryItem[] | null>(null);
  useEffect(() => {
    api.technician.history().then(setItems).catch(() => setItems([]));
  }, []);

  const totals = new Map<string, number>();
  for (const i of items ?? []) totals.set(i.currency, (totals.get(i.currency) ?? 0) + (i.payout_cents ?? 0));

  return (
    <Screen>
      <Stack.Screen options={{ title: t('My jobs') }} />
      <Title>{t('Earnings')}</Title>
      <Body>{totals.size ? [...totals].map(([cur, cents]) => formatPrice(cents, cur)).join(' + ') : formatPrice(0, 'cad')}</Body>
      <Body muted>{t('Your share of each job before tax. Payouts go to your bank through Stripe (coming next).')}</Body>
      {items && items.length === 0 && <Body muted>{t('No finished jobs yet.')}</Body>}
      <FlatList
        data={items ?? []}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ gap: 10 }}
        renderItem={({ item }) => (
          <View style={{ backgroundColor: BRAND.surface, borderRadius: 14, padding: 14, gap: 4 }}>
            <Text style={{ fontSize: 16, fontWeight: '600' }}>{item.title}</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text>{item.completed_at ? new Date(item.completed_at).toLocaleDateString(locale()) : ''} · {item.delivery_mode === 'remote' ? t('Remote') : t('On site')}</Text>
              <Text style={{ fontWeight: '700' }}>{formatPrice(item.payout_cents, item.currency)}</Text>
            </View>
            {item.rating != null && <Text style={{ color: BRAND.green }}>{'★'.repeat(item.rating)}{'☆'.repeat(5 - item.rating)}</Text>}
          </View>
        )}
      />
    </Screen>
  );
}
