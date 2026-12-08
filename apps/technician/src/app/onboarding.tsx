import type { SkillCategory, TechnicianProfile, TransportMode } from '@eze/client';
import { t } from '@eze/client';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Pressable, Switch, Text, View } from 'react-native';
import { useLang } from '@/lib/i18n';
import { COUNTRIES, type Country } from '@/lib/regions';
import { finishPendingUpload, takeSelfie } from '@/lib/uploadDocument';
import { DocumentList } from '@/lib/DocumentList';
import { categoryIcon } from '@/lib/skillIcons';
import { api, supabase } from '@/lib/supabase';
import { Avatar, Body, Button, Card, Chip, Field, Hero, Icon, Page, Steps, Subtitle, UI } from '@/lib/ui';

/** How the technician travels to on-site jobs (old sign-up "mode of transport"). */
const TRANSPORT: { value: TransportMode; label: string; icon: 'car-outline' | 'bicycle-outline' | 'bus-outline' | 'walk-outline' | 'speedometer-outline' }[] = [
  { value: 'car', label: 'Car', icon: 'car-outline' },
  { value: 'motorcycle', label: 'Motorcycle', icon: 'speedometer-outline' },
  { value: 'bicycle', label: 'Bicycle', icon: 'bicycle-outline' },
  { value: 'transit', label: 'Public transit', icon: 'bus-outline' },
  { value: 'walk', label: 'On foot', icon: 'walk-outline' },
];
export const STEPS = ['about', 'address', 'work', 'skills', 'documents', 'taxes', 'payouts', 'review'] as const;
const GST_HST = /^\d{9}RT\d{4}$/;
const QST = /^\d{10}TQ\d{4}$/;
const cleanTax = (v: string) => v.toUpperCase().replace(/[\s-]/g, '');
const LEVELS = [
  { value: 1, label: 'Basic' },
  { value: 2, label: 'Good' },
  { value: 3, label: 'Expert' },
];
const RADII = [10, 25, 50, 100];

/**
 * Technician sign-up, one step per screen (like the old Eze Tech service-provider app): about you, how you work,
 * skills, documents, getting paid, then send for review. The profile screen reopens single steps with ?step=N&edit=1.
 */
export default function Onboarding() {
  const params = useLocalSearchParams<{ step?: string; edit?: string }>();
  const editing = params.edit === '1';
  const named = STEPS.indexOf(params.step as (typeof STEPS)[number]);
  const [step, setStep] = useState(named >= 0 ? named : Math.min(Math.max(Number(params.step ?? 0) || 0, 0), STEPS.length - 1));
  const lang = useLang();
  const [profile, setProfile] = useState<TechnicianProfile | null>(null);
  const [categories, setCategories] = useState<SkillCategory[]>([]);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [adult, setAdult] = useState(false);
  const [country, setCountry] = useState<Country | null>(null);
  const [region, setRegion] = useState<string | null>(null);
  const [city, setCity] = useState('');
  const [street, setStreet] = useState('');
  const [postal, setPostal] = useState('');
  const [taxRegistered, setTaxRegistered] = useState(false);
  const [gst, setGst] = useState('');
  const [qst, setQst] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  // The photo just taken, shown right away while it uploads (and if the upload fails, so they see what happened).
  const [localPhoto, setLocalPhoto] = useState<string | null>(null);
  // Set when a step is opened with Edit from the last screen: saving goes back there instead of to the next step.
  const [returnTo, setReturnTo] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bio, setBio] = useState('');
  const [onsite, setOnsite] = useState(true);
  const [remote, setRemote] = useState(false);
  const [radius, setRadius] = useState(25);
  const [transport, setTransport] = useState<TransportMode | null>(null);
  const [vehicle, setVehicle] = useState('');
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const reload = useCallback(async () => setProfile(await api.technician.profile()), []);
  const load = useCallback(() => {
    setLoadError(null);
    // If Android closed the app while the camera was open, finish uploading that photo first.
    finishPendingUpload()
      .then((done) => {
        if (done === 'document') setStep(STEPS.indexOf('documents'));
      })
      .catch((e) => Alert.alert(t('Your last photo did not upload'), (e as Error).message))
      .then(() => Promise.all([api.technician.profile(), api.skills()]))
      .then(([p, c]) => {
        setProfile(p);
        setCategories(c);
        const [f0, ...rest] = (p.full_name ?? '').trim().split(/\s+/);
        setFirstName(p.first_name ?? f0 ?? '');
        setLastName(p.last_name ?? rest.join(' '));
        setEmail(p.email ?? '');
        setAdult(!!p.adult_confirmed_at);
        setCountry(COUNTRIES.find((x) => x.code === p.home_country_code) ?? null);
        setRegion(p.home_region_code ?? null);
        setCity(p.home_city ?? '');
        setStreet(p.home_street ?? '');
        setPostal(p.home_postal_code ?? '');
        setTaxRegistered(!!p.tax_registered);
        setGst(p.gst_hst_number ?? '');
        setQst(p.qst_number ?? '');
        setBusinessName(p.business_name ?? '');
        setBio(p.bio ?? '');
        setOnsite(p.offers_onsite);
        setRemote(p.offers_remote);
        setRadius(p.service_radius_km);
        setTransport(p.transport_mode);
        setVehicle(p.vehicle_text ?? '');
        setLevels(Object.fromEntries(p.skills.map((s) => [s.skill_id, s.proficiency])));
      })
      .catch((e) => setLoadError((e as Error).message));
  }, []);
  useEffect(load, [load]);

  const emailOk = email.trim() === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const postalOk = !!country && country.postal.re.test(postal.trim());
  const addressOk = !!country && !!region && city.trim().length >= 2 && street.trim().length >= 3 && postalOk;
  const isQuebec = country?.code === 'CA' && region === 'QC';
  const gstOk = !taxRegistered || GST_HST.test(cleanTax(gst));
  const qstOk = !taxRegistered || !isQuebec || qst.trim() === '' || QST.test(cleanTax(qst));

  const save = (k: (typeof STEPS)[number]) =>
    api.technician.saveProfile({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: email.trim() || undefined,
      adultConfirmed: adult,
      bio: bio.trim() || undefined,
      offersOnsite: onsite,
      offersRemote: remote,
      serviceRadiusKm: radius,
      transportMode: transport,
      vehicleText: transport === 'car' || transport === 'motorcycle' ? vehicle.trim() : '',
      skills: Object.entries(levels).filter(([, l]) => l > 0).map(([skillId, proficiency]) => ({ skillId, proficiency })),
      homeAddress: addressOk && country && region
        ? { countryCode: country.code, regionCode: region, city: city.trim(), street: street.trim(), postalCode: postal.trim() }
        : undefined,
      tax: k === 'taxes' && country?.code === 'CA'
        ? { registered: taxRegistered, gstHstNumber: taxRegistered ? cleanTax(gst) : undefined, qstNumber: taxRegistered && isQuebec && qst.trim() ? cleanTax(qst) : undefined, businessName: businessName.trim() || undefined }
        : undefined,
    });

  const key = STEPS[step]!;
  const skillCount = Object.values(levels).filter((l) => l > 0).length;
  const canContinue =
    key === 'about' ? firstName.trim().length >= 1 && lastName.trim().length >= 1 && adult && emailOk
    : key === 'address' ? addressOk
    : key === 'work' ? onsite || remote
    : key === 'skills' ? skillCount > 0
    : key === 'taxes' ? gstOk && qstOk
    : true;

  async function next() {
    setBusy(true);
    try {
      if (key !== 'documents' && key !== 'payouts' && key !== 'review') await save(key);
      if (editing) return router.back();
      if (returnTo != null) {
        setStep(returnTo);
        setReturnTo(null);
        return;
      }
      if (key === 'review') {
        await save(key);
        await api.technician.submitForReview();
        setDone(true);
        return;
      }
      setStep((s) => s + 1);
    } catch (e) {
      Alert.alert(t('Something went wrong'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const back = () => {
    if (returnTo != null) {
      setStep(returnTo);
      setReturnTo(null);
    } else if (step > 0 && !editing) setStep((s) => s - 1);
    else if (router.canGoBack()) router.back();
    else
      Alert.alert(t('Leave sign-up?'), t('What you saved is kept. You can come back with the same phone number.'), [
        { text: t('Stay'), style: 'cancel' },
        { text: t('Sign out'), style: 'destructive', onPress: () => void supabase.auth.signOut() },
      ]);
  };
  // Android's back button goes to the previous step instead of closing the whole sign-up.
  const backRef = useRef(back);
  backRef.current = back;
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        backRef.current();
        return true;
      });
      return () => sub.remove();
    }, []),
  );

  const editStep = (k: (typeof STEPS)[number]) => {
    setReturnTo(STEPS.indexOf('review'));
    setStep(STEPS.indexOf(k));
  };

  async function changePhoto(source: 'camera' | 'gallery') {
    setPhotoBusy(true);
    try {
      const saved = await takeSelfie(source, setLocalPhoto);
      if (saved) setProfile(saved);
    } catch (e) {
      setLocalPhoto(null);
      Alert.alert(t('Your photo did not upload'), (e as Error).message);
    } finally {
      setPhotoBusy(false);
    }
  }
  const askPhoto = () =>
    Alert.alert(t('Profile photo'), t('Take a selfie now, or pick a photo of your face from your gallery.'), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('From gallery'), onPress: () => void changePhoto('gallery') },
      { text: t('Take a selfie'), onPress: () => void changePhoto('camera') },
    ]);

  if (!profile) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.background, padding: 24, gap: 16 }}>
        {loadError ? (
          <>
            <Body center>{t('Could not load your profile')}</Body>
            <Body muted center>{loadError}</Body>
            <Button label={t('Try again')} onPress={load} />
          </>
        ) : (
          <ActivityIndicator color={UI.green} />
        )}
      </View>
    );
  }

  if (done) {
    return (
      <Page footer={<Button label={t('Go to my home screen')} onPress={() => router.replace('/')} />}>
        <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
          <Hero icon="checkmark-done" tone="green" title={t('Thanks, {name}!', { name: firstName.trim() })} subtitle={t('Your profile was sent. Our team checks it and we will let you know once you are approved.')} />
          {profile.missing_documents.length > 0 && (
            <Card tone="yellow">
              <Body>{t('To be approved we still need {docs}. You can add them any time from My profile.', { docs: profile.missing_documents.map((m) => t(m)).join(t(' and ')) })}</Body>
            </Card>
          )}
        </View>
      </Page>
    );
  }

  // Say why the button is greyed out, instead of leaving people guessing.
  const why = canContinue
    ? null
    : key === 'about'
      ? !firstName.trim() || !lastName.trim() ? t('Add your first and last name.') : !emailOk ? t('Please check the email address') : t('Tick "I am 18 years old or older" to continue.')
      : key === 'address' ? t('Fill in every line of your address to continue.')
      : key === 'work' ? t('Choose on-site visits, remote support, or both.')
      : key === 'skills' ? t('Pick at least one skill to continue.')
      : key === 'taxes' ? t('Check the tax number format, or turn the switch off.')
      : null;
  const footer = (
    <View style={{ gap: 8 }}>
      {why ? <Text style={{ color: '#B45309', textAlign: 'center', fontWeight: '600' }}>{why}</Text> : null}
      <Button
      label={editing ? t('Save') : key === 'review' ? t('Send my profile for review') : key === 'payouts' || key === 'documents' ? t('Continue') : t('Save and continue')}
      icon={key === 'review' && !editing ? 'paper-plane-outline' : undefined}
      onPress={next}
      busy={busy}
      disabled={!canContinue}
      />
    </View>
  );

  return (
    // A new key per step so each step opens at the top instead of where the last one was scrolled.
    <Page key={key} footer={footer}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={back} hitSlop={10}>
          <Icon name={editing ? 'close' : 'arrow-back'} size={26} />
        </Pressable>
        <View style={{ flex: 1 }}>{!editing && <Steps current={step} total={STEPS.length} label={t('Step {n} of {total}', { n: step + 1, total: STEPS.length })} />}</View>
      </View>

      {key === 'about' && (
        <>
          <Hero icon="person-circle-outline" title={t('Tell us about you')} subtitle={t('Customers see your photo, your first name, your rating and this short intro.')} />
          <View style={{ alignItems: 'center', gap: 10 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Take a selfie')}
              disabled={photoBusy}
              onPress={askPhoto}
            >
              <Avatar name={`${firstName} ${lastName}`} uri={localPhoto ?? profile.avatar_url} size={110} />
              <View style={{ position: 'absolute', right: 0, bottom: 0, width: 38, height: 38, borderRadius: 19, backgroundColor: UI.green, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: UI.background }}>
                {photoBusy ? <ActivityIndicator color="#fff" /> : <Icon name="camera" size={18} color="#fff" />}
              </View>
            </Pressable>
            <Text style={{ fontWeight: '700', color: profile.avatar_url ? UI.greenDark : UI.ink }}>
              {photoBusy && localPhoto ? t('Saving your photo…') : profile.avatar_url ? t('Looking good! Tap to change it.') : t('Tap the circle to add your profile photo')}
            </Text>
            <Body muted center>{t('Face the camera in good light, no sunglasses or hat. We compare it with your ID.')}</Body>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field label={t('First name')} value={firstName} onChangeText={setFirstName} autoComplete="given-name" textContentType="givenName" autoCapitalize="words" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label={t('Last name')} value={lastName} onChangeText={setLastName} autoComplete="family-name" textContentType="familyName" autoCapitalize="words" />
            </View>
          </View>
          <Body muted>{t('As on your ID.')}</Body>
          <Field
            label={t('Email')}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            autoCapitalize="none"
            placeholder="name@example.com"
            hint={!emailOk ? t('Please check the email address') : t('For receipts and important account messages.')}
          />
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: adult }}
            onPress={() => setAdult(!adult)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1.5, borderColor: adult ? UI.green : UI.line, padding: 14 }}
          >
            <Icon name={adult ? 'checkbox' : 'square-outline'} size={26} color={adult ? UI.greenDark : UI.muted} />
            <Text style={{ flex: 1, fontSize: 16, color: UI.ink }}>{t('I am 18 years old or older')}</Text>
          </Pressable>
          <Field
            label={t('Your experience (optional)')}
            value={bio}
            onChangeText={setBio}
            multiline
            maxLength={1000}
            placeholder={t('Example: 8 years fixing laptops and home networks. Microsoft certified.')}
            hint={t('{n} of 1000 characters', { n: bio.length })}
          />
        </>
      )}

      {key === 'address' && (
        <>
          <Hero icon="home-outline" title={t('Where do you live?')} subtitle={t('Kept private. We use it to check your documents and taxes, never shown to customers.')} />
          <Text style={{ fontWeight: '700', color: UI.ink }}>{t('Country')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {COUNTRIES.map((c) => (
              <Chip key={c.code} label={lang === 'fr' ? c.fr : c.en} selected={country?.code === c.code} onPress={() => { if (country?.code !== c.code) { setCountry(c); setRegion(null); } }} />
            ))}
          </View>
          {country && (
            <>
              <Text style={{ fontWeight: '700', color: UI.ink }}>{country.code === 'CA' ? t('Province or territory') : t('State')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {country.regions.map((x) => <Chip key={x.code} label={lang === 'fr' ? x.fr : x.en} selected={region === x.code} onPress={() => setRegion(x.code)} />)}
              </View>
            </>
          )}
          {country && region && (
            <>
              <Field label={t('City')} value={city} onChangeText={setCity} autoComplete="postal-address-locality" textContentType="addressCity" autoCapitalize="words" />
              <Field label={t('Street address')} value={street} onChangeText={setStreet} autoComplete="street-address" textContentType="streetAddressLine1" placeholder={t('Number, street, apartment')} />
              <Field
                label={lang === 'fr' ? country.postal.fr : country.postal.en}
                value={postal}
                onChangeText={setPostal}
                autoCapitalize="characters"
                autoComplete="postal-code"
                textContentType="postalCode"
                keyboardType={country.code === 'US' ? 'number-pad' : 'default'}
                placeholder={country.postal.example}
                hint={postal.length > 2 && !postalOk ? t('Example: {example}', { example: country.postal.example }) : undefined}
              />
            </>
          )}
        </>
      )}

      {key === 'work' && (
        <>
          <Hero icon="navigate-circle-outline" title={t('How do you want to work?')} subtitle={t('Choose one or both. You can change this any time.')} />
          <ChoiceCard icon="car-outline" title={t('On-site visits')} text={t("Go to the customer's home or office.")} value={onsite} onChange={setOnsite} />
          {onsite && (
            <Card>
              <Text style={{ fontWeight: '700', color: UI.ink }}>{t('How far will you travel?')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {RADII.map((r) => (
                  <Chip key={r} label={`${r} km`} selected={radius === r} onPress={() => setRadius(r)} />
                ))}
              </View>
              <Text style={{ fontWeight: '700', color: UI.ink }}>{t('How do you get around?')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {TRANSPORT.map((m) => (
                  <Chip key={m.value} icon={m.icon} label={t(m.label)} selected={transport === m.value} onPress={() => setTransport(m.value)} />
                ))}
              </View>
              {(transport === 'car' || transport === 'motorcycle') && (
                <Field value={vehicle} onChangeText={setVehicle} maxLength={120} placeholder={t('Make, model and colour (e.g. Grey Honda Civic)')} />
              )}
            </Card>
          )}
          <ChoiceCard icon="desktop-outline" title={t('Remote support')} text={t('Help customers anywhere by screen sharing.')} value={remote} onChange={setRemote} />
        </>
      )}

      {key === 'skills' && (
        <>
          <Hero icon="construct-outline" title={t('What can you fix?')} subtitle={t('Pick your skills and your level. We only ring you for jobs that match.')} />
          {skillCount > 0 && <Body muted>{t('{n} skills chosen', { n: skillCount })}</Body>}
          {categories.map((c) => {
            const chosen = c.skills.filter((s) => (levels[s.id] ?? 0) > 0).length;
            const isOpen = open === c.id;
            return (
              <View key={c.id} style={{ backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1, borderColor: chosen ? UI.green : UI.line, overflow: 'hidden' }}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }} onPress={() => setOpen(isOpen ? null : c.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
                  <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: chosen ? UI.greenSoft : UI.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={categoryIcon(c.slug)} size={22} color={chosen ? UI.greenDark : UI.ink} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{c.name}</Text>
                    {chosen > 0 && <Text style={{ color: UI.greenDark, fontWeight: '600' }}>{t('{n} chosen', { n: chosen })}</Text>}
                  </View>
                  <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={20} color={UI.muted} />
                </Pressable>
                {isOpen &&
                  c.skills.map((s) => {
                    const level = levels[s.id] ?? 0;
                    return (
                      <View key={s.id} style={{ borderTopWidth: 1, borderTopColor: UI.line, padding: 14, gap: 8 }}>
                        <Text style={{ fontSize: 15, fontWeight: '600', color: UI.ink }}>{s.name}</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                          {LEVELS.map((l) => (
                            <Chip key={l.value} label={t(l.label)} selected={level === l.value} onPress={() => setLevels((m) => ({ ...m, [s.id]: level === l.value ? 0 : l.value }))} />
                          ))}
                        </View>
                      </View>
                    );
                  })}
              </View>
            );
          })}
        </>
      )}

      {key === 'documents' && (
        <>
          <Hero icon="folder-open-outline" title={t('Your documents')} subtitle={t('For each document: take a photo now, pick a photo from your gallery, or choose a PDF or file (Downloads, Drive…).')} />
          <Card tone="green">
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Icon name="lock-closed-outline" size={20} color={UI.greenDark} />
              <View style={{ flex: 1, gap: 6 }}>
                <Body>{t('Kept private: only you and the Eze Tech review team can see them. Never upload bank details here.')}</Body>
                <Body muted>{t('Proof you can work in Canada or the USA: passport, citizenship card, permanent resident card, work permit, or green card.')}</Body>
              </View>
            </View>
          </Card>
          <DocumentList profile={profile} onChange={reload} />
          {!editing && <Body muted center>{t('Missing something? You can continue and add it later.')}</Body>}
        </>
      )}

      {key === 'taxes' && (
        <>
          <Hero icon="receipt-outline" title={t('Sales tax')} subtitle={t('So your earnings and invoices are handled correctly.')} />
          {country?.code === 'US' ? (
            <Card>
              <Body>{t('No tax number is needed here. When you set up payouts, Stripe asks for your US tax details (W-9) and sends you a 1099 form each year.')}</Body>
            </Card>
          ) : (
            <>
              <Card>
                <Body>
                  {isQuebec
                    ? t('In Quebec, once you earn more than $30,000 in 4 quarters you must register for GST and QST. Under that, you are a small supplier and registering is optional.')
                    : t('Once you earn more than $30,000 in 4 quarters you must register for GST/HST. Under that, you are a small supplier and registering is optional.')}
                </Body>
              </Card>
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: taxRegistered }}
                onPress={() => setTaxRegistered(!taxRegistered)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1.5, borderColor: taxRegistered ? UI.green : UI.line, padding: 14 }}
              >
                <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: UI.ink }}>
                  {isQuebec ? t('I am registered for GST and QST') : t('I am registered for GST/HST')}
                </Text>
                <Switch value={taxRegistered} onValueChange={setTaxRegistered} trackColor={{ true: UI.green }} />
              </Pressable>
              {taxRegistered && (
                <>
                  <Field
                    label={t('GST/HST number')}
                    value={gst}
                    onChangeText={setGst}
                    autoCapitalize="characters"
                    placeholder="123456789 RT0001"
                    hint={gst.length > 3 && !GST_HST.test(cleanTax(gst)) ? t('9 digits, then RT and 4 digits, for example 123456789 RT0001') : undefined}
                  />
                  {isQuebec && (
                    <Field
                      label={t('QST number')}
                      value={qst}
                      onChangeText={setQst}
                      autoCapitalize="characters"
                      placeholder="1234567890 TQ0001"
                      hint={qst.length > 3 && !QST.test(cleanTax(qst)) ? t('10 digits, then TQ and 4 digits, for example 1234567890 TQ0001') : undefined}
                    />
                  )}
                  <Field label={t('Business name (optional)')} value={businessName} onChangeText={setBusinessName} maxLength={160} placeholder={t('If you work under a business name')} />
                </>
              )}
              {!country && <Body muted>{t('Add your address first so we know which taxes apply.')}</Body>}
            </>
          )}
          <Body muted center>{t('Not sure? Skip for now and add it later from My profile.')}</Body>
        </>
      )}

      {key === 'payouts' && (
        <>
          <Hero icon="wallet-outline" tone="green" title={t('Getting paid')} subtitle={t('You keep 70% of the price of every job (before tax). Stripe sends it to your bank account.')} />
          <Card>
            <Row icon="shield-checkmark-outline" text={t('Your bank details are entered on Stripe’s secure page, never in this app.')} />
            <Row icon="flash-outline" text={t('Paid once the customer confirms the job is done.')} />
            <Row icon="cash-outline" text={t('Customers pay by card in the app. Never accept cash.')} />
          </Card>
          <Button label={t('Set up payouts now')} variant="green" icon="open-outline" onPress={() => router.push('/payouts')} />
          <Body muted center>{t('Or tap Continue and do it later. You need it before your first job.')}</Body>
        </>
      )}

      {key === 'review' && (
        <>
          <Hero icon="clipboard-outline" title={t('Check and send')} subtitle={t('Our team reviews every technician before they can take jobs.')} />
          <Summary
            icon="person-outline"
            title={t('About you')}
            text={[`${firstName} ${lastName}`.trim() || '—', profile.avatar_url ? null : t('No selfie yet')].filter(Boolean).join(' · ')}
            warn={!profile.avatar_url}
            onEdit={() => editStep('about')}
          />
          <Summary
            icon="home-outline"
            title={t('Address')}
            text={addressOk ? `${city.trim()}, ${region}` : t('Not added yet')}
            warn={!addressOk}
            onEdit={() => editStep('address')}
          />
          <Summary
            icon="navigate-outline"
            title={t('How you work')}
            text={[onsite ? t('On-site, up to {n} km', { n: radius }) : null, remote ? t('Remote support') : null].filter(Boolean).join(' · ')}
            onEdit={() => editStep('work')}
          />
          <Summary icon="construct-outline" title={t('Skills')} text={t('{n} skills chosen', { n: skillCount })} onEdit={() => editStep('skills')} />
          <Summary
            icon="folder-open-outline"
            title={t('Documents')}
            text={profile.missing_documents.length ? t('Still needed: {docs}', { docs: profile.missing_documents.map((m) => t(m)).join(t(' and ')) }) : t('All required documents added')}
            warn={profile.missing_documents.length > 0}
            onEdit={() => editStep('documents')}
          />
          {country?.code === 'CA' && (
            <Summary
              icon="receipt-outline"
              title={t('Sales tax')}
              text={taxRegistered ? [cleanTax(gst), isQuebec && qst ? cleanTax(qst) : null].filter(Boolean).join(' · ') : t('Small supplier (not registered)')}
              onEdit={() => editStep('taxes')}
            />
          )}
        </>
      )}
    </Page>
  );
}

function ChoiceCard({ icon, title, text, value, onChange }: { icon: 'car-outline' | 'desktop-outline'; title: string; text: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} onPress={() => onChange(!value)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1.5, borderColor: value ? UI.green : UI.line, padding: 14 }}>
      <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: value ? UI.greenSoft : UI.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={24} color={value ? UI.greenDark : UI.ink} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{title}</Text>
        <Text style={{ color: UI.muted }}>{text}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: UI.green }} />
    </Pressable>
  );
}

function Row({ icon, text }: { icon: 'shield-checkmark-outline' | 'flash-outline' | 'cash-outline'; text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
      <Icon name={icon} size={20} color={UI.greenDark} />
      <Text style={{ flex: 1, color: UI.ink, lineHeight: 20 }}>{text}</Text>
    </View>
  );
}

function Summary({ icon, title, text, onEdit, warn }: { icon: 'person-outline' | 'navigate-outline' | 'construct-outline' | 'folder-open-outline' | 'home-outline' | 'receipt-outline'; title: string; text: string; onEdit: () => void; warn?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1, borderColor: UI.line, padding: 14 }}>
      <Icon name={warn ? 'alert-circle-outline' : icon} size={22} color={warn ? '#B45309' : UI.greenDark} />
      <View style={{ flex: 1 }}>
        <Subtitle>{title}</Subtitle>
        <Text style={{ color: warn ? '#B45309' : UI.muted }}>{text}</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={onEdit} hitSlop={8}>
        <Text style={{ color: UI.greenDark, fontWeight: '700' }}>{t('Edit')}</Text>
      </Pressable>
    </View>
  );
}
