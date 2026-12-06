import { t } from '@eze/client';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { setLang, useLang } from '@/lib/i18n';
import { Body, Button, Icon, type IconName, Logo, Page, UI } from '@/lib/ui';

const BENEFITS: { icon: IconName; title: string; text: string }[] = [
  { icon: 'notifications-outline', title: 'Jobs come to you', text: 'Nearby customers who need your skills ring your phone.' },
  { icon: 'time-outline', title: 'Work when you want', text: 'Go online or offline with one tap. No shifts, no boss.' },
  { icon: 'card-outline', title: 'Get paid fast', text: 'You keep 70% of every job, sent to your bank by Stripe.' },
];

/** First screen when signed out: what Eze Tech Pro is, then Sign up or Sign in. */
export default function Welcome() {
  const lang = useLang();
  return (
    <Page
      footer={
        <>
          <Button label={t('Sign up as a technician')} icon="person-add-outline" onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signup' } })} />
          <Button label={t('I already have an account')} variant="secondary" onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signin' } })} />
        </>
      }
    >
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Language')}
          onPress={() => void setLang(lang === 'fr' ? 'en' : 'fr')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 99, backgroundColor: UI.surface, borderWidth: 1, borderColor: UI.line }}
        >
          <Icon name="globe-outline" size={16} />
          <Text style={{ fontWeight: '700' }}>{lang === 'fr' ? 'English' : 'Français'}</Text>
        </Pressable>
      </View>

      <View style={{ alignItems: 'center', gap: 6, marginTop: 12 }}>
        <Logo size={220} />
        <View style={{ backgroundColor: UI.green, borderRadius: 99, paddingVertical: 4, paddingHorizontal: 12 }}>
          <Text style={{ color: '#fff', fontWeight: '800', letterSpacing: 1 }}>PRO</Text>
        </View>
        <Text style={{ fontSize: 28, fontWeight: '800', textAlign: 'center', color: UI.ink, marginTop: 10 }}>{t('Earn money fixing tech near you')}</Text>
        <Body muted center>{t('For technicians, IT pros and freelancers.')}</Body>
      </View>

      <View style={{ gap: 14, marginTop: 10 }}>
        {BENEFITS.map((b) => (
          <View key={b.title} style={{ flexDirection: 'row', gap: 14, alignItems: 'center', backgroundColor: UI.surface, borderRadius: UI.radius, padding: 14, borderWidth: 1, borderColor: UI.line }}>
            <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: UI.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={b.icon} size={24} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{t(b.title)}</Text>
              <Text style={{ color: UI.muted, lineHeight: 19 }}>{t(b.text)}</Text>
            </View>
          </View>
        ))}
      </View>
    </Page>
  );
}
