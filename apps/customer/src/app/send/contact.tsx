import { DROPOFF_METHOD_INFO, PACKAGE_PLACE_INFO, PICKUP_METHOD_INFO, t } from '@eze/client';
import { PACKAGE_PLACES, type DropoffMethod, type PackagePlace, type PickupMethod } from '@eze/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { prettyPhone, toE164 } from '@/lib/phone';
import { draft, type Side, useDraft } from '@/lib/sendPackage';
import { Button, Card, Choice, Field, Icon, type IconName, ListRow, Page, SectionLabel, TopBar, UI } from '@/lib/ui';

const PLACE_ICON: Record<PackagePlace, IconName> = { house: 'home-outline', apartment: 'business-outline', office: 'briefcase-outline', hotel: 'bed-outline', other: 'location-outline' };
/** What the courier needs to find the door, by kind of place. */
const UNIT_TEXT: Record<PackagePlace, string> = {
  house: 'Which door? (optional)',
  apartment: 'Apartment and buzzer number',
  office: 'Company, floor and suite',
  hotel: 'Hotel name and room number',
  other: 'How to find it (optional)',
};
const METHOD_ICON: Record<DropoffMethod, IconName> = { curb: 'walk-outline', door: 'hand-left-outline', leave: 'exit-outline' };

/** Who is at this end, how to find the door, and how the package changes hands. */
export default function SendContact() {
  const { side = 'pickup' } = useLocalSearchParams<{ side: Side }>();
  const d = useDraft();
  const p = d[side];
  const mine = (d.direction === 'sending') === (side === 'pickup');
  const [phone, setPhone] = useState(() => {
    const e = toE164(p.phone);
    return e ? prettyPhone(e) : p.phone;
  });
  const set = (patch: Parameters<typeof draft.setSide>[1]) => draft.setSide(side, patch);

  function save() {
    const e164 = toE164(phone);
    if (!p.name.trim()) return Alert.alert(t('Contact'), t('Please enter the name of the person there.'));
    if (!e164) return Alert.alert(t('Contact'), t('Please check the phone number'));
    if ((p.place === 'apartment' || p.place === 'office' || p.place === 'hotel') && !p.unit.trim()) {
      return Alert.alert(t(PACKAGE_PLACE_INFO[p.place].label), t('Please add the unit or room so the courier can find it.'));
    }
    set({ phone: e164, ready: true });
    // First time through, go straight to the other end.
    const other: Side = side === 'pickup' ? 'dropoff' : 'pickup';
    if (!draft.get()[other].ready) router.replace({ pathname: '/send/spot', params: { side: other } });
    else router.back();
  }

  const methods = side === 'pickup' ? (['curb', 'door'] as const) : (['curb', 'door', 'leave'] as const);
  const detail = (m: DropoffMethod) =>
    side === 'pickup'
      ? m === 'curb' ? t('The person there brings it to the street') : t('The courier comes to the door')
      : m === 'curb' ? t('The person there meets the courier at the street') : m === 'door' ? t('The courier hands it over at the door') : t('Nobody needs to be there. The courier takes a photo.');
  return (
    <Page
      top={<TopBar title={side === 'pickup' ? t('Pickup details') : t('Drop-off details')} subtitle={p.address} />}
      footer={<Button label={t('Save and continue')} onPress={save} />}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityRole="tablist">
        {PACKAGE_PLACES.map((x) => {
          const on = p.place === x;
          return (
            <Pressable
              key={x}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => set({ place: x })}
              style={{ minWidth: 84, alignItems: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 12, borderRadius: 18, borderWidth: 2, borderColor: on ? UI.forest : UI.line, backgroundColor: on ? UI.mint : UI.surface }}
            >
              <Icon name={PLACE_ICON[x]} color={on ? UI.forest : UI.muted} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: on ? UI.forest : UI.ink }}>{t(PACKAGE_PLACE_INFO[x].label)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <ListRow icon="location-outline" title={p.address} subtitle={t('Change the address or the pin')} onPress={() => router.replace({ pathname: '/send/spot', params: { side } })} />
      </Card>
      <Field label={t(UNIT_TEXT[p.place])} value={p.unit} onChangeText={(unit) => set({ unit })} maxLength={60} />
      <SectionLabel>{side === 'pickup' ? t('Who hands it over?') : t('Who receives it?')}</SectionLabel>
      <Field label={t('Name')} value={p.name} onChangeText={(name) => set({ name })} maxLength={120} autoComplete={mine ? 'name' : 'off'} />
      <Field label={t('Phone number')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} autoComplete={mine ? 'tel' : 'off'}
        hint={mine ? t('Only your courier sees it, and only during the delivery.') : t('Only the courier sees it. We may text them a link to follow the delivery, so please let them know.')} />
      <SectionLabel>{side === 'pickup' ? t('How do we pick it up?') : t('How do we hand it over?')}</SectionLabel>
      {methods.map((m) => (
        <Choice
          key={m}
          icon={METHOD_ICON[m]}
          label={t(side === 'pickup' ? PICKUP_METHOD_INFO[m as PickupMethod].label : DROPOFF_METHOD_INFO[m].label)}
          detail={detail(m)}
          selected={p.method === m}
          onPress={() => set({ method: m as PickupMethod })}
        />
      ))}
      <Field label={t('Note for the courier (optional)')} value={p.instructions} onChangeText={(instructions) => set({ instructions })} multiline maxLength={500} style={{ minHeight: 80 }}
        placeholder={p.method === 'curb' ? t('For example: in front of the pharmacy, blue car') : t('For example: ring twice, side entrance')} />
    </Page>
  );
}
