import { i18n, t } from '@eze/client';
import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Pressable, Text, View } from 'react-native';
import { COUNTRIES, type Country } from '@/lib/regions';
import { api } from '@/lib/supabase';
import { Body, Button, Card, Chip, Field, Hero, Icon, Page, Steps, UI } from '@/lib/ui';

type Kind = 'personal' | 'business';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function KindCard({ icon, title, text, selected, onPress }: { icon: 'person-outline' | 'business-outline'; title: string; text: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={onPress}
      style={{ flexDirection: 'row', gap: 14, alignItems: 'center', padding: 18, borderRadius: UI.radius, borderWidth: 2, borderColor: selected ? UI.green : UI.line, backgroundColor: selected ? UI.greenSoft : UI.surface }}>
      <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: selected ? UI.surface : UI.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={28} color={selected ? UI.greenDark : UI.ink} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 18, fontWeight: '800', color: UI.ink }}>{title}</Text>
        <Text style={{ color: UI.muted, lineHeight: 19 }}>{text}</Text>
      </View>
      <Icon name={selected ? 'radio-button-on' : 'radio-button-off'} color={selected ? UI.greenDark : UI.muted} />
    </Pressable>
  );
}

/**
 * Sign-up after the phone check (Georges, Dec 2026): 1) Personal or Business, 2) name and email (and business name),
 * 3) address: country → province/state → city → street → postal/ZIP code. A business account also creates the business.
 */
export default function SignUp() {
  const fr = i18n.get() === 'fr';
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<Kind | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [business, setBusiness] = useState('');
  const [country, setCountry] = useState<Country | null>(null);
  const [region, setRegion] = useState<string | null>(null);
  const [city, setCity] = useState('');
  const [street, setStreet] = useState('');
  const [postal, setPostal] = useState('');
  const [busy, setBusy] = useState(false);

  // Prefill the address with where the phone is now (the customer can change everything).
  useEffect(() => {
    (async () => {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted) return;
      const pos = await Location.getLastKnownPositionAsync();
      if (!pos) return;
      const [p] = await Location.reverseGeocodeAsync(pos.coords);
      const c = COUNTRIES.find((x) => x.code === p?.isoCountryCode);
      if (!p || !c) return;
      setCountry((cur) => cur ?? c);
      const reg = c.regions.find((x) => x.code === p.region || x.en === p.region || x.fr === p.region);
      if (reg) setRegion((cur) => cur ?? reg.code);
      if (p.city) setCity((cur) => cur || p.city!);
      if (p.street) setStreet((cur) => cur || [p.streetNumber, p.street].filter(Boolean).join(' '));
      if (p.postalCode) setPostal((cur) => cur || p.postalCode!);
    })().catch(() => {});
  }, []);

  const name = (x: { en: string; fr: string }) => (fr ? x.fr : x.en);
  const regions = useMemo(() => country?.regions ?? [], [country]);
  const postalOk = !!country && country.postal.re.test(postal.trim());
  const ready =
    step === 0 ? !!kind
    : step === 1 ? firstName.trim().length > 0 && lastName.trim().length > 0 && EMAIL.test(email.trim()) && (kind === 'personal' || business.trim().length >= 2)
    : !!country && !!region && city.trim().length > 0 && street.trim().length >= 3 && postalOk;

  async function finish() {
    if (!country || !region || !kind) return;
    setBusy(true);
    try {
      const regionName = regions.find((x) => x.code === region)?.en ?? region;
      // Find the map point: the full address first, then the postal code, then the city (so a new street or an
      // unusual spelling does not block sign-up).
      const tries = [
        `${street.trim()}, ${city.trim()}, ${regionName} ${postal.trim()}, ${country.en}`,
        `${postal.trim()}, ${country.en}`,
        `${city.trim()}, ${regionName}, ${country.en}`,
      ];
      let hit: Location.LocationGeocodedLocation | undefined;
      for (const q of tries) {
        [hit] = await Location.geocodeAsync(q).catch(() => []);
        if (hit) break;
      }
      if (!hit) throw new Error(t("We couldn't find that address. Check the street and city."));
      await api.me.signup({
        accountType: kind,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        businessName: kind === 'business' ? business.trim() : undefined,
        address: { countryCode: country.code, regionCode: region, city: city.trim(), street: street.trim(), postalCode: postal.trim(), lat: hit.latitude, lng: hit.longitude },
      });
      router.replace('/');
    } catch (e) {
      Alert.alert(t('Could not save'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const next = () => (step < 2 ? setStep(step + 1) : void finish());
  // Android's back button goes to the previous step instead of leaving sign-up (and losing what was typed).
  const stepRef = useRef(step);
  stepRef.current = step;
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (stepRef.current === 0) return false;
        setStep(stepRef.current - 1);
        return true;
      });
      return () => sub.remove();
    }, []),
  );
  return (
    // A new key per step so each step opens at the top.
    <Page
      key={step}
      footer={
        <View style={{ gap: 8 }}>
          <Button label={step < 2 ? t('Continue') : t('Finish sign-up')} icon={step < 2 ? 'arrow-forward' : 'checkmark'} disabled={!ready} busy={busy} onPress={next} />
          {step > 0 && <Button label={t('Back')} variant="ghost" onPress={() => setStep(step - 1)} />}
        </View>
      }
    >
      <Steps current={step} total={3} label={t('Step {n} of {total}', { n: step + 1, total: 3 })} />

      {step === 0 && (
        <>
          <Hero icon="sparkles-outline" title={t('What kind of account?')} subtitle={t('You can book for yourself, or for your company with invoices in its name.')} />
          <KindCard icon="person-outline" title={t('Personal')} text={t('For you and your home.')} selected={kind === 'personal'} onPress={() => setKind('personal')} />
          <KindCard icon="business-outline" title={t('Business')} text={t('For a company, office or store. Invoices in the business name.')} selected={kind === 'business'} onPress={() => setKind('business')} />
        </>
      )}

      {step === 1 && (
        <>
          <Hero icon={kind === 'business' ? 'business-outline' : 'person-outline'} title={kind === 'business' ? t('About your business') : t('About you')} subtitle={t('Your technician sees your first name. Your invoices use these details.')} />
          {kind === 'business' && <Field label={t('Business name')} value={business} onChangeText={setBusiness} autoCapitalize="words" maxLength={200} />}
          {kind === 'business' && <Body muted>{t('Contact person')}</Body>}
          <Field label={t('First name')} value={firstName} onChangeText={setFirstName} autoComplete="given-name" textContentType="givenName" autoCapitalize="words" maxLength={80} />
          <Field label={t('Last name')} value={lastName} onChangeText={setLastName} autoComplete="family-name" textContentType="familyName" autoCapitalize="words" maxLength={80} />
          <Field label={t('Email')} hint={email.trim().length > 3 && !EMAIL.test(email.trim()) ? t('Please check the email address') : t('For your receipts and invoices.')} value={email} onChangeText={setEmail} autoComplete="email" textContentType="emailAddress" keyboardType="email-address" autoCapitalize="none" maxLength={200} />
        </>
      )}

      {step === 2 && (
        <>
          <Hero icon="home-outline" title={kind === 'business' ? t('Business address') : t('Home address')} subtitle={t('Saved so you can book in one tap. You can add more addresses later.')} />
          <Text style={{ fontWeight: '700', color: UI.ink }}>{t('Country')}</Text>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {COUNTRIES.map((c) => (
              <Chip key={c.code} label={name(c)} selected={country?.code === c.code} onPress={() => { if (country?.code !== c.code) { setCountry(c); setRegion(null); } }} />
            ))}
          </View>
          {country && (
            <>
              <Text style={{ fontWeight: '700', color: UI.ink }}>{country.code === 'CA' ? t('Province or territory') : t('State')}</Text>
              <Card style={{ padding: 10 }}>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {regions.map((x) => <Chip key={x.code} label={name(x)} selected={region === x.code} onPress={() => setRegion(x.code)} />)}
                </View>
              </Card>
              <Field label={t('City')} value={city} onChangeText={setCity} autoComplete="postal-address-locality" textContentType="addressCity" autoCapitalize="words" maxLength={100} />
              <Field label={t('Street address')} hint={t('Number, street, and apartment or suite')} value={street} onChangeText={setStreet} autoComplete="street-address" textContentType="streetAddressLine1" maxLength={200} />
              <Field
                label={name(country.postal)}
                hint={postal.length > 2 && !postalOk ? t('Example: {example}', { example: country.postal.example }) : undefined}
                value={postal}
                onChangeText={setPostal}
                autoComplete="postal-code"
                textContentType="postalCode"
                autoCapitalize="characters"
                keyboardType={country.code === 'US' ? 'number-pad' : 'default'}
                maxLength={10}
              />
            </>
          )}
        </>
      )}
    </Page>
  );
}
