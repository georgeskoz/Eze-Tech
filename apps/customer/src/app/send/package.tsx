import type { PackageConfig } from '@eze/client';
import { formatPrice, locale, PACKAGE_CATEGORY_INFO, PACKAGE_SIZE_INFO, t } from '@eze/client';
import { needsCar, PACKAGE_CATEGORIES, PACKAGE_MAX_KG, PACKAGE_SIZES, type PackageSize } from '@eze/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Image, Pressable, Text, View } from 'react-native';
import { addPackagePhoto } from '@/lib/packagePhoto';
import { draft, toCents, useDraft } from '@/lib/sendPackage';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Chip, Choice, Field, Icon, type IconName, Page, SectionLabel, Steps, TopBar, UI } from '@/lib/ui';

const SIZE_ICON: Record<PackageSize, IconName> = { envelope: 'mail-outline', small: 'cube-outline', medium: 'bag-handle-outline', large: 'file-tray-stacked-outline' };

/** Step 2: size, weight, what is inside, what it's worth, a photo, and "it's sealed and allowed". */
export default function SendPackageDetails() {
  const d = useDraft();
  const [config, setConfig] = useState<PackageConfig | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (d.pickup.spot) api.packages.config(d.pickup.spot).then(setConfig).catch(() => {});
  }, [d.pickup.spot]);
  const max = d.size ? PACKAGE_MAX_KG[d.size] : 23;
  const limit = config?.maxValueCents ?? 10000;
  const kg = (n: number) => `${n.toLocaleString(locale())} kg`;
  const weigh = (by: number) => draft.set({ weightKg: Math.min(max, Math.max(1, d.weightKg + by)), quote: null });

  async function photo(source: 'camera' | 'gallery') {
    setBusy(true);
    try {
      const p = await addPackagePhoto(source);
      if (p) draft.set({ photo: p });
    } catch (e) {
      Alert.alert(t('Photo'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function next() {
    const value = toCents(d.valueText);
    const stop = !d.size ? t('Please choose a size.')
      : !d.category || d.contents.trim().length < 3 ? t("Please say what's inside.")
      : value == null ? t('Please enter what it is worth.')
      : value > limit ? t('We can carry packages worth up to {amount}.', { amount: formatPrice(limit, config?.currency) })
      : !d.sealed ? t('Please confirm the package is sealed and allowed.') : null;
    if (stop) return Alert.alert(t('Your package'), stop);
    router.push('/send/speed');
  }

  return (
    <Page top={<TopBar title={t('Your package')} subtitle={t('So we send the right courier')} />} footer={<Button label={t('See delivery options')} onPress={next} />}>
      <Card><Steps current={1} total={4} label={t('Step {n} of {total}', { n: 2, total: 4 })} tags={[t('Package')]} /></Card>
      <SectionLabel>{t('Size')}</SectionLabel>
      {PACKAGE_SIZES.map((s) => (
        <Choice
          key={s}
          icon={SIZE_ICON[s]}
          label={t(PACKAGE_SIZE_INFO[s].label)}
          detail={t('Up to {weight}', { weight: kg(PACKAGE_MAX_KG[s]) })}
          selected={d.size === s}
          onPress={() => draft.set({ size: s, weightKg: Math.min(d.weightKg, PACKAGE_MAX_KG[s]), quote: null })}
        />
      ))}
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{t('Weight')}</Text>
          <Body muted>{d.size && needsCar(d.size, d.weightKg) ? t('A courier with a car will take it') : t('Your best guess is fine')}</Body>
        </View>
        {([['remove', -1, t('Lighter')], ['add', 1, t('Heavier')]] as const).map(([icon, by, label], i) => (
          <View key={icon} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            {i === 1 ? <Text accessibilityLiveRegion="polite" style={{ minWidth: 56, textAlign: 'center', fontSize: 18, fontWeight: '800', color: UI.ink }}>{kg(d.weightKg)}</Text> : null}
            <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => weigh(by)} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: UI.mint, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={icon} color={UI.forest} />
            </Pressable>
          </View>
        ))}
      </Card>
      <SectionLabel>{t("What's inside?")}</SectionLabel>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {PACKAGE_CATEGORIES.map((c) => <Chip key={c} label={t(PACKAGE_CATEGORY_INFO[c].label)} selected={d.category === c} onPress={() => draft.set({ category: c })} />)}
      </View>
      <Field value={d.contents} onChangeText={(contents) => draft.set({ contents })} placeholder={t('For example: a book and a sweater')} accessibilityLabel={t("What's inside?")} maxLength={200} />
      <Field label={t('What is it worth?')} value={d.valueText} onChangeText={(valueText) => draft.set({ valueText })} keyboardType="decimal-pad" placeholder="40" maxLength={9}
        hint={t('Up to {amount}. Please send anything worth more with an insured carrier.', { amount: formatPrice(limit, config?.currency) })} />
      <SectionLabel>{t('Photo (optional)')}</SectionLabel>
      {d.photo ? (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Image source={{ uri: d.photo.uri }} style={{ width: 72, height: 72, borderRadius: 14 }} accessibilityLabel={t('Your package')} />
          <View style={{ flex: 1 }}><Body>{t('Your courier will know what to look for.')}</Body></View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Remove the photo')} onPress={() => draft.set({ photo: null })} hitSlop={10}><Icon name="close-circle" color={UI.muted} /></Pressable>
        </Card>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Button label={t('Take photo')} icon="camera-outline" variant="secondary" busy={busy} onPress={() => void photo('camera')} /></View>
          <View style={{ flex: 1 }}><Button label={t('From gallery')} icon="images-outline" variant="secondary" disabled={busy} onPress={() => void photo('gallery')} /></View>
        </View>
      )}
      <Choice multi label={t('It is sealed, ready, and allowed')} detail={t('Closed and packed so nothing breaks, leaks or falls out')} selected={d.sealed} onPress={() => draft.set({ sealed: !d.sealed })} />
      <Button label={t("What can't I send?")} variant="ghost" icon="alert-circle-outline" onPress={() => router.push('/send/rules')} />
    </Page>
  );
}
