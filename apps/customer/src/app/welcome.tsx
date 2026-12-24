import { t } from '@eze/client';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { setLang, useLang } from '@/lib/i18n';
import { Button, ForestHead, Icon, type IconName, Page, UI } from '@/lib/ui';

const BENEFITS: { icon: IconName; title: string; text: string }[] = [
  { icon: 'sparkles-outline', title: 'Try a quick fix first', text: 'Our assistant suggests simple fixes before you book.' },
  { icon: 'people-outline', title: 'Choose your technician', text: 'See nearby technicians with ratings, price and arrival time.' },
  { icon: 'pricetag-outline', title: 'Flat price, pay by card', text: 'You know the price before you book. No cash, no surprises.' },
];

/** First screen when signed out: what Eze Tech is, then Sign up or Sign in. */
export default function Welcome() {
  const lang = useLang();
  return (
    <Page
      bleed
      top={
        <ForestHead
          title={t('Tech help, right when you need it')}
          subtitle={t('Computers, phones, networks, smart home and more. At home or remotely.')}
          right={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Language')}
              onPress={() => void setLang(lang === 'fr' ? 'en' : 'fr')}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 99, backgroundColor: UI.forestLight, opacity: pressed ? 0.7 : 1 })}
            >
              <Icon name="globe-outline" size={16} color="#fff" />
              <Text style={{ fontWeight: '700', color: '#fff' }}>{lang === 'fr' ? 'English' : 'Français'}</Text>
            </Pressable>
          }
        />
      }
      footer={
        <>
          <Button label={t('Create an account')} onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signup' } })} />
          <Button label={t('I already have an account')} variant="secondary" onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signin' } })} />
        </>
      }
    >
      {BENEFITS.map((b) => (
        <View key={b.title} style={{ flexDirection: 'row', gap: 14, alignItems: 'center', backgroundColor: UI.surface, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: UI.line }}>
          <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: UI.mint, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={b.icon} size={24} color={UI.forest} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{t(b.title)}</Text>
            <Text style={{ color: UI.muted, lineHeight: 19 }}>{t(b.text)}</Text>
          </View>
        </View>
      ))}
    </Page>
  );
}
