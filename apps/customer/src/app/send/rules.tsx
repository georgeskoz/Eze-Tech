import type { PackageConfig } from '@eze/client';
import { formatPrice, PROHIBITED_ITEMS, t } from '@eze/client';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { draft } from '@/lib/sendPackage';
import { api } from '@/lib/supabase';
import { Body, Card, Icon, MoneyRow, Page, SectionLabel, TopBar, UI } from '@/lib/ui';

/** The package rules in plain words: what's not allowed, how the price is made, failed deliveries, and responsibility. */
export default function PackageRules() {
  const [config, setConfig] = useState<PackageConfig | null>(null);
  useEffect(() => {
    const at = draft.get().pickup.spot;
    if (at) api.packages.config(at).then(setConfig).catch(() => {});
  }, []);
  const r = config?.rate;
  const price = (c: number) => formatPrice(c, config?.currency);
  const para = (title: string, lines: string[]) => (
    <>
      <SectionLabel>{title}</SectionLabel>
      <Card>{lines.map((x) => <Body key={x}>{x}</Body>)}</Card>
    </>
  );
  return (
    <Page top={<TopBar title={t('Package rules')} />}>
      <SectionLabel>{t('Never send')}</SectionLabel>
      <Card style={{ gap: 12 }}>
        {PROHIBITED_ITEMS.map((x) => (
          <View key={x.label} style={{ flexDirection: 'row', gap: 12 }}>
            <Icon name="close-circle" size={20} color={UI.danger} />
            <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, color: UI.ink }}>{t(x.label)}</Text>
          </View>
        ))}
        <Body muted>{t('A courier can refuse any package that looks unsafe or not allowed. We report illegal items to the police and can close the account.')}</Body>
      </Card>
      {r ? (
        <>
          <SectionLabel>{t('How the price is made')}</SectionLabel>
          <Card>
            <MoneyRow label={t('Base price, first {n} km included', { n: r.included_km })} amount={price(r.base_cents)} />
            <MoneyRow label={t('Each km after that')} amount={price(r.per_km_cents)} />
            <MoneyRow label={t('Medium package')} amount={`+ ${price(r.medium_cents)}`} />
            <MoneyRow label={t('Large package')} amount={`+ ${price(r.large_cents)}`} />
            <MoneyRow label={t('Express')} amount={`+ ${price(r.express_cents)}`} />
            <Body muted>{t('Plus sales tax. You always see the full price before you order.')}</Body>
          </Card>
        </>
      ) : null}
      {para(t("If it can't be delivered"), [
        t('The courier waits, calls and writes to the person. You can also switch to "Leave at the door" while the courier is on the way.'),
        t('If it still fails, the package comes back to the pickup address. You pay for the delivery and {n}% of its price for the trip back, plus tax. The tip is not charged.', { n: config?.returnPercent ?? 50 }),
      ])}
      {para(t('Cancelling'), [t('Free until the courier has the package. After that it is either delivered or brought back.')])}
      {para(t('If something goes wrong'), [
        t('Report a problem in the app within 14 days. We check the photos, the code and the route, and refund you when we got it wrong.'),
        t('Packages are not insured by Eze-Tech. Please do not send anything worth more than {amount}, or anything you could not replace. Your rights under the law stay the same.', { amount: price(config?.maxValueCents ?? 10000) }),
      ])}
      {para(t('Privacy'), [t('Your courier sees names, phone numbers and door details only during the delivery. We erase them 90 days later.')])}
    </Page>
  );
}
