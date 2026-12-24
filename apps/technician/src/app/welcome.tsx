import { t } from '@eze/client';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { setLang, useLang } from '@/lib/i18n';
import { Body, Button, Icon, type IconName, NightHead, Page, UI } from '@/lib/ui';

const POINTS: { icon: IconName; title: string; text: string }[] = [
  { icon: 'notifications-outline', title: 'Jobs ring on your phone', text: 'You have 30 seconds to accept or decline.' },
  { icon: 'wallet-outline', title: 'You keep 70% of every job', text: 'Sent to your bank by Stripe.' },
  { icon: 'card-outline', title: 'Customers pay by card in the app', text: 'Never take cash, so you never chase a payment.' },
  { icon: 'time-outline', title: 'Work when you want', text: 'Go online or offline with one tap. No shifts, no boss.' },
];

/** First screen when signed out: what Eze-Tech Pro offers, then Sign up or Sign in. */
export default function Welcome() {
  const lang = useLang();
  return (
    <Page
      bleed
      footer={
        <>
          <Button label={t('Sign up as a technician')} onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signup' } })} />
          <Button label={t('I already have an account')} variant="secondary" onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signin' } })} />
        </>
      }
    >
      {/* Scrolls with the page, so everything fits on small phones. */}
      <View style={{ marginHorizontal: -22, marginTop: -22 }}>
        <NightHead
          title={t('Get jobs that fit your skills')}
          subtitle={t('Nearby customers who need your skills ring your phone. Accept in one tap.')}
          right={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Language')}
              onPress={() => void setLang(lang === 'fr' ? 'en' : 'fr')}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 99, backgroundColor: UI.nightSoft, opacity: pressed ? 0.7 : 1 })}
            >
              <Icon name="globe-outline" size={16} color="#fff" />
              <Text style={{ fontWeight: '700', color: '#fff' }}>{lang === 'fr' ? 'English' : 'Français'}</Text>
            </Pressable>
          }
        >
          {POINTS.map((p) => (
            <View key={p.title} style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
              <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: UI.nightSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={p.icon} color={UI.yellow} />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: '#fff' }}>{t(p.title)}</Text>
                <Text style={{ fontSize: 14, lineHeight: 19, color: UI.onNight }}>{t(p.text)}</Text>
              </View>
            </View>
          ))}
        </NightHead>
      </View>
      <Body muted center>{t('Need tech help instead? Get the Eze-Tech app.')}</Body>
    </Page>
  );
}
