import type { Organization, SavedAddress } from '@eze/client';
import { formatPrice, t } from '@eze/client';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';
import { booking, trail, useBooking } from '@/lib/booking';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Chip, Choice, Field, Icon, type IconName, Page, SectionLabel, StepCard, TopBar, UI } from '@/lib/ui';

/** Saved places called Home or Office get their own icon. */
const placeIcon = (label: string | null): IconName => (/home|maison|domicile/i.test(label ?? '') ? 'home-outline' : /office|work|bureau|travail/i.test(label ?? '') ? 'business-outline' : 'bookmark-outline');

/** Step 4: on site or remote, the address (here, a saved one, or typed), notes for the technician, and for whom. */
export default function Details() {
  const b = useBooking();
  const [saved, setSaved] = useState<SavedAddress[]>([]);
  const [orgs, setOrgs] = useState<Organization[]>([]);

  useEffect(() => {
    api.me.addresses().then(setSaved).catch(() => {});
    api.organizations.mine().then((o) => setOrgs(o.filter((x) => x.can_request))).catch(() => {});
  }, []);
  // Prefill with the street the phone reports; the customer adds the apartment or buzzer.
  useEffect(() => {
    if (b.placeId === null && !b.addressText && b.where?.street) booking.set({ addressText: b.where.street });
  }, [b.placeId, b.addressText, b.where]);

  const modes = b.service?.deliveryModes ?? [];
  function next() {
    if (b.mode === 'onsite' && b.placeId === null && b.addressText.trim().length < 5) {
      return Alert.alert(t('Where should the technician go?'), t('Please type your address, with the apartment or buzzer number.'));
    }
    router.push('/book/review');
  }

  return (
    <Page
      top={<TopBar title={t('Visit details')} subtitle={trail(b)} />}
      footer={
        <>
          {b.service ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Body muted>{t('Held on your card, plus tax')}</Body>
              <Text style={{ fontSize: 22, fontWeight: '800', color: UI.ink }}>{formatPrice(b.service.priceCents, b.service.currency)}</Text>
            </View>
          ) : null}
          <Button label={t('Continue')} onPress={next} />
        </>
      }
    >
      <StepCard step={4} tags={[b.category?.name, b.service?.name]} />
      {b.aiSummary ? (
        <Card style={{ borderColor: UI.green, borderWidth: 1.5 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: UI.green, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="sparkles" size={15} color="#fff" />
            </View>
            <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{t('Eze filled this in for you')}</Text>
          </View>
          <Body>{b.aiSummary}</Body>
        </Card>
      ) : null}
      {modes.length > 1 && (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Chip icon="home-outline" label={t('Come to me')} selected={b.mode === 'onsite'} onPress={() => booking.set({ mode: 'onsite' })} />
          <Chip icon="laptop-outline" label={t('Remote support')} selected={b.mode === 'remote'} onPress={() => booking.set({ mode: 'remote' })} />
        </View>
      )}
      {b.mode === 'remote' ? (
        <Body muted>{t('The technician connects to your computer over the internet. No visit needed.')}</Body>
      ) : (
        <>
          <SectionLabel>{t('Where should the technician go?')}</SectionLabel>
          {saved.map((a) => (
            <Choice key={a.id} icon={placeIcon(a.label)} label={a.label ?? a.address_text} detail={a.label ? a.address_text : undefined} selected={b.placeId === a.id} onPress={() => booking.set({ placeId: a.id })} />
          ))}
          <Choice icon="navigate-outline" label={t('Here')} detail={b.addressText || b.where?.city || undefined} selected={b.placeId === null} onPress={() => booking.set({ placeId: null })} />
          {b.placeId === null ? (
            <Field value={b.addressText} onChangeText={(addressText) => booking.set({ addressText })} placeholder={t('Address, apartment or buzzer')} autoComplete="street-address" />
          ) : null}
        </>
      )}
      <Field label={t('Notes for the technician')} value={b.notes} onChangeText={(notes) => booking.set({ notes })} placeholder={t('Anything the technician should know')} multiline maxLength={2000} />
      {orgs.length > 0 && (
        <>
          <SectionLabel>{t('Who is this for?')}</SectionLabel>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip label={t('For me')} selected={b.forOrg === null} onPress={() => booking.set({ forOrg: null })} />
            {orgs.map((o) => (
              <Chip key={o.id} icon="business-outline" label={t('For {name}', { name: o.legal_name })} selected={b.forOrg === o.id} onPress={() => booking.set({ forOrg: o.id })} />
            ))}
          </View>
        </>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1 }}><Body>{t('Match me with the best technician automatically')}</Body></View>
        <Switch trackColor={{ true: UI.green, false: UI.line }} thumbColor="#fff" accessibilityLabel={t('Match me with the best technician automatically')} value={b.autoMatch} onValueChange={(autoMatch) => booking.set({ autoMatch })} />
      </View>
    </Page>
  );
}
