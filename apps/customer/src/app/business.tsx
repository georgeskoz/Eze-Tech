import type { Organization } from '@eze/client';
import { BRAND, t } from '@eze/client';
import { Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Field, Screen, Title } from '@/lib/ui';

/**
 * Business account: register a company and add the contact people who can request support for it.
 * Invoices for those requests are addressed to the company; owners see all of them.
 */
export default function Business() {
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [legalName, setLegalName] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [gst, setGst] = useState('');
  const [qst, setQst] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactName, setContactName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.organizations.mine().then(setOrgs).catch(() => {}), []);
  useEffect(() => void load(), [load]);
  const owned = orgs.find((o) => o.role === 'owner');

  async function create() {
    setBusy(true);
    try {
      await api.organizations.create({ legalName, billingEmail: billingEmail || undefined, gstNumber: gst || undefined, qstNumber: qst || undefined });
      await load();
    } catch (e) {
      Alert.alert(t('Could not create the business'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function addContact() {
    if (!owned) return;
    setBusy(true);
    try {
      const r = await api.organizations.addContact(owned.id, { email: contactEmail, fullName: contactName || undefined });
      Alert.alert(t('Contact added'), r.added ? t('They can now request support for your business.') : t('They will join your business when they sign up with this email.'));
      setContactEmail('');
      setContactName('');
    } catch (e) {
      Alert.alert(t('Could not add the contact'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: t('Business account') }} />
      <ScrollView contentContainerStyle={{ gap: 12 }}>
        {orgs.map((o) => (
          <View key={o.id} style={{ backgroundColor: BRAND.surface, borderRadius: 12, padding: 14 }}>
            <Text style={{ fontSize: 17, fontWeight: '600' }}>{o.legal_name}</Text>
            <Text style={{ color: BRAND.muted }}>{o.role === 'owner' ? t('You manage this business') : t('You can request support for this business')}</Text>
          </View>
        ))}
        {!owned && (
          <>
            <Title>{t('Register your business')}</Title>
            <Field value={legalName} onChangeText={setLegalName} placeholder={t('Business legal name')} />
            <Field value={billingEmail} onChangeText={setBillingEmail} placeholder={t('Billing email (invoices)')} keyboardType="email-address" autoCapitalize="none" />
            <Field value={gst} onChangeText={setGst} placeholder={t('GST/HST number (optional)')} />
            <Field value={qst} onChangeText={setQst} placeholder={t('QST number (optional)')} />
            <Button label={t('Create business account')} onPress={create} busy={busy} />
          </>
        )}
        {owned && (
          <>
            <Title>{t('Add a contact person')}</Title>
            <Body muted>{t('Contacts can request support for {name}. Invoices go to the business.', { name: owned.legal_name })}</Body>
            <Field value={contactName} onChangeText={setContactName} placeholder={t('Name')} />
            <Field value={contactEmail} onChangeText={setContactEmail} placeholder={t('Email')} keyboardType="email-address" autoCapitalize="none" />
            <Button label={t('Add contact')} onPress={addContact} busy={busy} />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
