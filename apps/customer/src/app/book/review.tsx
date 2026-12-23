import { formatPrice, t } from '@eze/client';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { booking, describe, taxLines, trail, useBooking } from '@/lib/booking';
import { holdCard } from '@/lib/pay';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Icon, ListRow, MoneyRow, Page, StepCard, TopBar, UI } from '@/lib/ui';
import type { SavedAddress } from '@eze/client';

/**
 * Step 5 (the old "Cart"): service, issues, address, price + sales tax = total. The total is held on the card
 * (not charged) and the request goes out; the customer then picks a technician. Charged only when they confirm the job is done.
 */
export default function Review() {
  const b = useBooking();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedAddress[]>([]);
  useEffect(() => {
    if (b.placeId) api.me.addresses().then(setSaved).catch(() => {});
  }, [b.placeId]);
  if (!b.service || !b.where) return <Page top={<TopBar title={t('Review and pay')} />}><Body muted>{t('Loading…')}</Body></Page>;
  const service = b.service;
  const where = b.where;
  const { lines, total } = taxLines(service.priceCents, b.catalog?.taxes);
  const place = b.placeId ? saved.find((a) => a.id === b.placeId) : null;
  const picked = b.issues.filter((i) => b.issueIds.includes(i.id)).map((i) => i.name);
  if (b.otherIssue.trim()) picked.push(b.otherIssue.trim());

  async function send() {
    setBusy(true);
    try {
      const job = await api.jobs.create({
        serviceId: service.id,
        deliveryMode: b.mode,
        description: describe(b),
        issueIds: b.issueIds,
        matchMode: b.autoMatch ? 'auto' : 'customer_pick',
        lat: b.mode === 'onsite' && place ? place.lat : where.lat,
        lng: b.mode === 'onsite' && place ? place.lng : where.lng,
        addressText: b.mode === 'onsite' ? (place ? place.address_text : b.addressText.trim()) : undefined,
        countryCode: where.countryCode,
        regionCode: where.regionCode,
        organizationId: b.forOrg ?? undefined,
        aiSummary: b.aiSummary,
        aiSelfHelpShown: b.aiShown,
      });
      // Card only: hold the total first. Charged only when the customer confirms the job is done.
      const held = await holdCard(job.id).catch(async (e) => {
        await api.jobs.cancel(job.id, 'Card not added').catch(() => {});
        throw e;
      });
      if (!held) {
        await api.jobs.cancel(job.id, 'Card not added').catch(() => {});
        return;
      }
      await api.jobs.submit(job.id);
      booking.set({ category: null, service: null, issueIds: [], otherIssue: '', notes: '', aiSummary: undefined, aiShown: false });
      // Replaces the request steps with the job screen, so Back goes home.
      router.replace({ pathname: '/job/[id]', params: { id: job.id } });
    } catch (e) {
      Alert.alert(t('Could not send request'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page
      top={<TopBar title={t('Review and pay')} subtitle={trail(b)} />}
      footer={
        <Button
          label={b.autoMatch ? t('Hold {total} and find me a technician', { total: formatPrice(total, service.currency) }) : t('Hold {total} and see technicians', { total: formatPrice(total, service.currency) })}
          busy={busy}
          onPress={send}
        />
      }
    >
      <StepCard step={5} tags={[b.category?.name, service.name]} />
      {picked.length > 0 && (
        <Card>
          <Text style={{ fontSize: 17, fontWeight: '800', color: UI.ink }}>{t('Unresolved issues')}</Text>
          {picked.map((x) => (
            <View key={x} style={{ flexDirection: 'row', gap: 12, paddingVertical: 4 }}>
              <Icon name="warning-outline" size={20} color={UI.danger} />
              <View style={{ flex: 1 }}><Body>{x}</Body></View>
            </View>
          ))}
        </Card>
      )}
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <ListRow
          icon={b.mode === 'remote' ? 'laptop-outline' : 'home-outline'}
          title={b.mode === 'remote' ? t('Remote support') : t('On-site visit')}
          subtitle={b.mode === 'onsite' ? (place?.address_text ?? b.addressText) : undefined}
          onPress={() => router.back()}
        />
      </Card>
      <Card>
        <MoneyRow label={service.name} amount={formatPrice(service.priceCents, service.currency)} />
        {lines.map((x) => <MoneyRow key={x.name} label={`${x.name} (${x.rate}%)`} amount={formatPrice(x.cents, service.currency)} />)}
        <View style={{ height: 1, backgroundColor: UI.line, marginVertical: 4 }} />
        <MoneyRow label={t('Total')} amount={formatPrice(total, service.currency)} bold />
      </Card>
      <Card tone="yellow" style={{ flexDirection: 'row', gap: 10 }}>
        <Icon name="shield-checkmark-outline" />
        <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: UI.ink }}>
          {t('We hold this amount on your card now. You are charged only when you confirm the job is done. Never pay a technician in cash.')}
        </Text>
      </Card>
    </Page>
  );
}
