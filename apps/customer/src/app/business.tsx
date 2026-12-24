import type { Organization } from '@eze/client';
import { t } from '@eze/client';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Field, Icon, Page, SectionLabel, TopBar, UI } from '@/lib/ui';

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
    <Page top={<TopBar title={t('Business account')} subtitle={owned?.legal_name} />}>
      {orgs.map((o) => (
        <Card key={o.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 54, height: 54, borderRadius: 16, backgroundColor: UI.yellow, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="business-outline" size={26} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 19, fontWeight: '800', color: UI.ink }}>{o.legal_name}</Text>
              <Text style={{ fontSize: 15, color: UI.muted }}>{o.role === 'owner' ? t('You manage this business') : t('You can request support for this business')}</Text>
            </View>
          </View>
          {o.role === 'owner' ? <Body>{t('Your contacts can request support. Invoices go to the business, not to the person who booked.')}</Body> : null}
        </Card>
      ))}
      {!owned && (
        <>
          <SectionLabel>{t('Register your business')}</SectionLabel>
          <Field value={legalName} onChangeText={setLegalName} placeholder={t('Business legal name')} />
          <Field value={billingEmail} onChangeText={setBillingEmail} placeholder={t('Billing email (invoices)')} keyboardType="email-address" autoCapitalize="none" />
          <Field value={gst} onChangeText={setGst} placeholder={t('GST/HST number (optional)')} />
          <Field value={qst} onChangeText={setQst} placeholder={t('QST number (optional)')} />
          <Button label={t('Create business account')} onPress={create} busy={busy} />
        </>
      )}
      {owned && (
        <>
          <SectionLabel>{t('Add a contact person')}</SectionLabel>
          <Card>
            <Field label={t('Name')} value={contactName} onChangeText={setContactName} />
            <Field label={t('Email')} value={contactEmail} onChangeText={setContactEmail} keyboardType="email-address" autoCapitalize="none" />
          </Card>
          <Button icon="add" label={t('Add contact')} onPress={addContact} busy={busy} />
        </>
      )}
    </Page>
  );
}
