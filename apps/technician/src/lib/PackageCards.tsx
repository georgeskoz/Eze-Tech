import type { ActiveJob, CurrentOffer } from '@eze/client';
import { DROPOFF_METHOD_INFO, formatPrice, locale, PACKAGE_CATEGORY_INFO, PACKAGE_SIZE_INFO, t } from '@eze/client';
import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { Badge, Body, Button, Card, Icon, UI } from '@/lib/ui';

const STAGE_TEXT: Record<string, string> = { accepted: 'Accepted', en_route: 'Going to the pickup', arrived: 'At the pickup', in_progress: 'Package on board' };

/** What a ringing package looks like: the trip, the size, the deadline and the pay. No names or phones yet. */
export function PackageOffer({ offer }: { offer: CurrentOffer }) {
  const p = offer.package!;
  const row = (icon: Parameters<typeof Icon>[0]['name'], title: string, text: string) => (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Icon name={icon} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: UI.ink }}>{title}</Text>
        <Body>{text}</Body>
      </View>
    </View>
  );
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, fontSize: 20, fontWeight: '700' }}>{t('Package delivery')}</Text>
        {p.speed === 'express' ? <Badge label={t('Express')} tone="green" /> : null}
      </View>
      {row('cube-outline', `${t('Pickup')} · ${t('{n} min away', { n: offer.eta_minutes ?? '?' })}`, offer.address_text ?? '')}
      {row('location-outline', `${t('Drop-off')} · ${p.distance_km.toLocaleString(locale())} km · ${t(DROPOFF_METHOD_INFO[p.dropoff_method].label)}`, p.dropoff_address)}
      <Body>{[t(PACKAGE_SIZE_INFO[p.size].label), `${p.weight_kg.toLocaleString(locale())} kg`, t(PACKAGE_CATEGORY_INFO[p.category].label)].join(' · ')}</Body>
      <Body>{t('Deliver by {time}', { time: new Date(p.deliver_by).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) })}</Body>
      {p.tip_cents ? <Body>{t('Includes a {amount} tip', { amount: formatPrice(p.tip_cents, offer.currency) })}</Body> : null}
    </>
  );
}

/** The delivery in progress, on the home screen. Every step is on the delivery's own screen. */
export function ActivePackageCard({ job }: { job: ActiveJob }) {
  return (
    <Card style={{ borderWidth: 2, borderColor: UI.green }}>
      <Text style={{ color: UI.green, fontWeight: '700' }}>{t(STAGE_TEXT[job.status] ?? 'Accepted')}</Text>
      <Text style={{ fontSize: 20, fontWeight: '700', color: UI.ink }}>{t('Package delivery')}</Text>
      <Body>{t('You earn {amount}', { amount: formatPrice(job.payout_cents, job.currency) })}</Body>
      <Button label={t('Open the delivery')} icon="cube-outline" onPress={() => router.push({ pathname: '/package/[id]', params: { id: job.id } })} />
    </Card>
  );
}
