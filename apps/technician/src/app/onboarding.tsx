import type { SkillCategory, TechnicianProfile, TransportMode } from '@eze/client';
import { t } from '@eze/client';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Switch, Text, View } from 'react-native';
import { DocumentList } from '@/lib/DocumentList';
import { categoryIcon } from '@/lib/skillIcons';
import { api, supabase } from '@/lib/supabase';
import { Body, Button, Card, Chip, Field, Hero, Icon, Page, Steps, Subtitle, UI } from '@/lib/ui';

/** How the technician travels to on-site jobs (old sign-up "mode of transport"). */
const TRANSPORT: { value: TransportMode; label: string; icon: 'car-outline' | 'bicycle-outline' | 'bus-outline' | 'walk-outline' | 'speedometer-outline' }[] = [
  { value: 'car', label: 'Car', icon: 'car-outline' },
  { value: 'motorcycle', label: 'Motorcycle', icon: 'speedometer-outline' },
  { value: 'bicycle', label: 'Bicycle', icon: 'bicycle-outline' },
  { value: 'transit', label: 'Public transit', icon: 'bus-outline' },
  { value: 'walk', label: 'On foot', icon: 'walk-outline' },
];
const STEPS = ['about', 'work', 'skills', 'documents', 'payouts', 'review'] as const;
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
  const [step, setStep] = useState(Math.min(Math.max(Number(params.step ?? 0) || 0, 0), STEPS.length - 1));
  const [profile, setProfile] = useState<TechnicianProfile | null>(null);
  const [categories, setCategories] = useState<SkillCategory[]>([]);
  const [fullName, setFullName] = useState('');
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
  useEffect(() => {
    Promise.all([api.technician.profile(), api.skills()])
      .then(([p, c]) => {
        setProfile(p);
        setCategories(c);
        setFullName(p.full_name ?? '');
        setBio(p.bio ?? '');
        setOnsite(p.offers_onsite);
        setRemote(p.offers_remote);
        setRadius(p.service_radius_km);
        setTransport(p.transport_mode);
        setVehicle(p.vehicle_text ?? '');
        setLevels(Object.fromEntries(p.skills.map((s) => [s.skill_id, s.proficiency])));
      })
      .catch((e) => Alert.alert(t('Could not load your profile'), e.message));
  }, []);

  const save = () =>
    api.technician.saveProfile({
      fullName: fullName.trim(),
      bio: bio.trim() || undefined,
      offersOnsite: onsite,
      offersRemote: remote,
      serviceRadiusKm: radius,
      transportMode: transport,
      vehicleText: transport === 'car' || transport === 'motorcycle' ? vehicle.trim() : '',
      skills: Object.entries(levels).filter(([, l]) => l > 0).map(([skillId, proficiency]) => ({ skillId, proficiency })),
    });

  const key = STEPS[step]!;
  const skillCount = Object.values(levels).filter((l) => l > 0).length;
  const canContinue = key === 'about' ? fullName.trim().length >= 2 : key === 'work' ? onsite || remote : key === 'skills' ? skillCount > 0 : true;

  async function next() {
    setBusy(true);
    try {
      if (key === 'about' || key === 'work' || key === 'skills') await save();
      if (editing) return router.back();
      if (key === 'review') {
        await save();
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
  const back = () => (step === 0 || editing ? (router.canGoBack() ? router.back() : void supabase.auth.signOut()) : setStep((s) => s - 1));

  if (!profile) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.background }}>
        <ActivityIndicator color={UI.green} />
      </View>
    );
  }

  if (done) {
    return (
      <Page footer={<Button label={t('Go to my home screen')} onPress={() => router.replace('/')} />}>
        <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
          <Hero icon="checkmark-done" tone="green" title={t('Thanks, {name}!', { name: fullName.trim().split(' ')[0] ?? '' })} subtitle={t('Your profile was sent. Our team checks it and we will let you know once you are approved.')} />
          {profile.missing_documents.length > 0 && (
            <Card tone="yellow">
              <Body>{t('To be approved we still need {docs}. You can add them any time from My profile.', { docs: profile.missing_documents.map((m) => t(m)).join(t(' and ')) })}</Body>
            </Card>
          )}
        </View>
      </Page>
    );
  }

  const footer = (
    <Button
      label={editing ? t('Save') : key === 'review' ? t('Send my profile for review') : key === 'payouts' || key === 'documents' ? t('Continue') : t('Save and continue')}
      icon={key === 'review' && !editing ? 'paper-plane-outline' : undefined}
      onPress={next}
      busy={busy}
      disabled={!canContinue}
    />
  );

  return (
    <Page footer={footer}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={back} hitSlop={10}>
          <Icon name={editing ? 'close' : 'arrow-back'} size={26} />
        </Pressable>
        <View style={{ flex: 1 }}>{!editing && <Steps current={step} total={STEPS.length} label={t('Step {n} of {total}', { n: step + 1, total: STEPS.length })} />}</View>
      </View>

      {key === 'about' && (
        <>
          <Hero icon="person-circle-outline" title={t('Tell us about you')} subtitle={t('Customers see your first name, your rating and this short intro.')} />
          <Field label={t('Full legal name')} value={fullName} onChangeText={setFullName} autoComplete="name" textContentType="name" placeholder={t('As on your ID')} autoCapitalize="words" />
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
          <Hero icon="folder-open-outline" title={t('Your documents')} subtitle={t('Take a photo with your camera or choose a file (photo or PDF) from your phone.')} />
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
          <Summary icon="person-outline" title={t('About you')} text={fullName || '—'} onEdit={() => setStep(0)} />
          <Summary
            icon="navigate-outline"
            title={t('How you work')}
            text={[onsite ? t('On-site, up to {n} km', { n: radius }) : null, remote ? t('Remote support') : null].filter(Boolean).join(' · ')}
            onEdit={() => setStep(1)}
          />
          <Summary icon="construct-outline" title={t('Skills')} text={t('{n} skills chosen', { n: skillCount })} onEdit={() => setStep(2)} />
          <Summary
            icon="folder-open-outline"
            title={t('Documents')}
            text={profile.missing_documents.length ? t('Still needed: {docs}', { docs: profile.missing_documents.map((m) => t(m)).join(t(' and ')) }) : t('All required documents added')}
            warn={profile.missing_documents.length > 0}
            onEdit={() => setStep(3)}
          />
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

function Summary({ icon, title, text, onEdit, warn }: { icon: 'person-outline' | 'navigate-outline' | 'construct-outline' | 'folder-open-outline'; title: string; text: string; onEdit: () => void; warn?: boolean }) {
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
