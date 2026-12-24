import { i18n, t } from '@eze/client';
import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Text, View } from 'react-native';
import { COUNTRIES, type Country } from '@/lib/regions';
import { api } from '@/lib/supabase';
import { type LatLng, TileMap } from '@/lib/TileMap';
import { Body, Button, Card, Choice, Field, Hero, Icon, Page, Select, Steps, TopBar, UI } from '@/lib/ui';

type Kind = 'personal' | 'business';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Steps with something to fill in; the thank-you screen comes after them. */
const STEPS = 4;

/**
 * Sign-up after the phone check (Georges, Dec 2026): 1) home or business, 2) name and email (and business name),
 * 3) country, province/state and city, 4) street and postal/ZIP code, then a thank-you. A business account also creates the business.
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
  const [unit, setUnit] = useState('');
  const [postal, setPostal] = useState('');
  const [here, setHere] = useState<LatLng | null>(null);
  const [busy, setBusy] = useState(false);

  // Prefill the address with where the phone is now (the customer can change everything).
  useEffect(() => {
    (async () => {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted) return;
      const pos = await Location.getLastKnownPositionAsync();
      if (!pos) return;
      setHere({ lat: pos.coords.latitude, lng: pos.coords.longitude });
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
    : step === 2 ? !!country && !!region && city.trim().length > 0
    : street.trim().length >= 3 && postalOk;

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
        address: { countryCode: country.code, regionCode: region, city: city.trim(), street: [street.trim(), unit.trim()].filter(Boolean).join(', '), postalCode: postal.trim(), lat: hit.latitude, lng: hit.longitude },
      });
      setStep(STEPS);
    } catch (e) {
      Alert.alert(t('Could not save'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const next = () => (step < STEPS - 1 ? setStep(step + 1) : void finish());
  // Android's back button goes to the previous step instead of leaving sign-up (and losing what was typed).
  const stepRef = useRef(step);
  stepRef.current = step;
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (stepRef.current === 0 || stepRef.current === STEPS) return false;
        setStep(stepRef.current - 1);
        return true;
      });
      return () => sub.remove();
    }, []),
  );
  if (step === STEPS) {
    return (
      <Page>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 116, height: 116, borderRadius: 58, backgroundColor: UI.green, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="checkmark" size={64} color="#fff" />
          </View>
          <Text accessibilityRole="header" style={{ fontSize: 32, fontWeight: '800', color: UI.ink }}>{t('Thank you!')}</Text>
          <Body muted center>{t("You're registered. You can book a technician now.")}</Body>
          <View style={{ alignSelf: 'stretch', marginTop: 10 }}>
            <Button label={t('Get started')} onPress={() => router.replace('/')} />
          </View>
        </View>
      </Page>
    );
  }

  const isBusiness = kind === 'business';
  const title = [t('Registration'), isBusiness ? t('Business info') : t('Personal info'), t('Address'), t('Address')][step]!;
  const regionText = regions.find((x) => x.code === region);
  return (
    // A new key per step so each step opens at the top.
    <Page
      key={step}
      top={<TopBar title={title} subtitle={t('Step {n} of {total}', { n: step + 1, total: STEPS })} back={step > 0} onBack={() => setStep(step - 1)} />}
      footer={<Button label={step < STEPS - 1 ? t('Continue') : t('Finish sign-up')} disabled={!ready} busy={busy} onPress={next} />}
    >
      <Steps current={step} total={STEPS} />

      {step === 0 && (
        <>
          <Hero icon="person-outline" title={t('Who are you?')} subtitle={t("Tell us how you'll use Eze-Tech.")} />
          <Choice icon="home-outline" label={t('Residential')} detail={t('Help for your home and family')} selected={kind === 'personal'} onPress={() => setKind('personal')} />
          <Choice icon="business-outline" label={t('Business')} detail={t('Help for your business or office, with invoices in its name')} selected={isBusiness} onPress={() => setKind('business')} />
        </>
      )}

      {step === 1 && (
        <>
          <Hero icon={isBusiness ? 'business-outline' : 'person-outline'} title={isBusiness ? t('Tell us about your business') : t('Tell us about you')} subtitle={t('Your technician sees your first name. Your invoices use these details.')} />
          {isBusiness && <Field icon="business-outline" label={t('Business name')} value={business} onChangeText={setBusiness} autoCapitalize="words" maxLength={200} />}
          {isBusiness && <Text style={{ fontSize: 16, fontWeight: '800', color: UI.ink }}>{t('Contact person')}</Text>}
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 1 }}><Field label={t('First name')} value={firstName} onChangeText={setFirstName} autoComplete="given-name" textContentType="givenName" autoCapitalize="words" maxLength={80} /></View>
            <View style={{ flex: 1 }}><Field label={t('Last name')} value={lastName} onChangeText={setLastName} autoComplete="family-name" textContentType="familyName" autoCapitalize="words" maxLength={80} /></View>
          </View>
          <Field icon="mail-outline" label={t('Email')} hint={email.trim().length > 3 && !EMAIL.test(email.trim()) ? t('Please check the email address') : t('For your receipts and invoices.')} value={email} onChangeText={setEmail} autoComplete="email" textContentType="emailAddress" keyboardType="email-address" autoCapitalize="none" maxLength={200} />
        </>
      )}

      {step === 2 && (
        <>
          {here ? <TileMap pins={[{ ...here, icon: isBusiness ? 'business' : 'home', label: t('You are here') }]} style={{ height: 160, borderRadius: 20 }} />
            : <Hero icon="location-outline" title={isBusiness ? t('Business address') : t('Home address')} subtitle={t('Saved so you can book in one tap. You can add more addresses later.')} />}
          <Select label={t('Country')} value={country?.code ?? null} options={COUNTRIES.map((c) => ({ value: c.code, text: name(c) }))}
            onChange={(code) => {
              if (code === country?.code) return;
              setCountry(COUNTRIES.find((c) => c.code === code)!);
              setRegion(null);
              setPostal('');
            }} />
          {country && (
            <>
              <Select label={country.code === 'CA' ? t('Province or territory') : t('State')} value={region} options={regions.map((x) => ({ value: x.code, text: name(x) }))} onChange={setRegion} />
              <Field icon="location-outline" label={t('City')} value={city} onChangeText={setCity} autoComplete="postal-address-locality" textContentType="addressCity" autoCapitalize="words" maxLength={100} />
            </>
          )}
        </>
      )}

      {step === 3 && country && (
        <>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20 }}>
            <Icon name="location-outline" color={UI.forest} />
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: UI.ink }}>{[city.trim(), regionText && name(regionText), name(country)].filter(Boolean).join(', ')}</Text>
          </Card>
          <Field label={t('Street address')} hint={t('Number and street')} value={street} onChangeText={setStreet} autoComplete="street-address" textContentType="streetAddressLine1" maxLength={160} />
          <Field label={t('Apt or unit (optional)')} value={unit} onChangeText={setUnit} textContentType="streetAddressLine2" maxLength={30} />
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
    </Page>
  );
}
