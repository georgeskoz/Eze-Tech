import type { Organization, SavedAddress } from '@eze/client';
import { t } from '@eze/client';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Switch, View } from 'react-native';
import { booking, useBooking } from '@/lib/booking';
import { api } from '@/lib/supabase';
import { Body, Chip, Field, Page, Steps, Subtitle, Title, Button } from '@/lib/ui';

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
    <Page header footer={<Button label={t('Next')} icon="arrow-forward" onPress={next} />}>
      <Steps current={3} total={5} label={t('Step {n} of {total}', { n: 4, total: 5 })} />
      <Title>{t('Where and how')}</Title>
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
          <Subtitle>{t('Where should the technician go?')}</Subtitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip icon="navigate-outline" label={t('Here')} selected={b.placeId === null} onPress={() => booking.set({ placeId: null })} />
            {saved.map((a) => (
              <Chip key={a.id} icon="bookmark-outline" label={a.label ?? a.address_text} selected={b.placeId === a.id} onPress={() => booking.set({ placeId: a.id })} />
            ))}
          </View>
          {b.placeId === null ? (
            <Field value={b.addressText} onChangeText={(addressText) => booking.set({ addressText })} placeholder={t('Address, apartment or buzzer')} autoComplete="street-address" />
          ) : (
            <Body muted>{saved.find((a) => a.id === b.placeId)?.address_text}</Body>
          )}
        </>
      )}
      <Field label={t('Notes for the technician')} value={b.notes} onChangeText={(notes) => booking.set({ notes })} placeholder={t('Anything the technician should know')} multiline maxLength={2000} />
      {orgs.length > 0 && (
        <>
          <Subtitle>{t('Who is this for?')}</Subtitle>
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
        <Switch value={b.autoMatch} onValueChange={(autoMatch) => booking.set({ autoMatch })} />
      </View>
    </Page>
  );
}
