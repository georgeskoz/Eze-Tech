import { t } from '@eze/client';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { FlatList, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BrandPanel, DEEP, MarkBadge, WordMark } from '@/lib/brand';
import { setLang, useLang } from '@/lib/i18n';
import { Button, Icon, type IconName, UI } from '@/lib/ui';

const SLIDES: { icon: IconName | null; title: string; text: string }[] = [
  { icon: null, title: 'Earn money fixing tech near you', text: 'For technicians, IT pros and freelancers.' },
  { icon: 'notifications-outline', title: 'Jobs come to you', text: 'Nearby customers who need your skills ring your phone. Accept in one tap.' },
  { icon: 'time-outline', title: 'Work when you want', text: 'Go online or offline with one tap. No shifts, no boss.' },
  { icon: 'card-outline', title: 'Get paid fast', text: 'You keep 70% of every job, sent to your bank by Stripe.' },
];

/** First screen when signed out: a few swipeable intro slides, then Sign up or Sign in. */
export default function Welcome() {
  const lang = useLang();
  const { width } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const list = useRef<FlatList>(null);
  const last = page === SLIDES.length - 1;

  return (
    <View style={{ flex: 1, backgroundColor: UI.background }}>
      <StatusBar style="light" />
      <BrandPanel minHeight={0}>
        <SafeAreaView edges={['top']}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6 }}>
            <WordMark size={24} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Language')}
              onPress={() => void setLang(lang === 'fr' ? 'en' : 'fr')}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.14)' }}
            >
              <Icon name="globe-outline" size={16} color="#fff" />
              <Text style={{ fontWeight: '700', color: '#fff' }}>{lang === 'fr' ? 'English' : 'Français'}</Text>
            </Pressable>
          </View>
          <View style={{ alignItems: 'center', paddingVertical: 26 }}>
            <MarkBadge size={120} />
          </View>
        </SafeAreaView>
      </BrandPanel>

      <FlatList
        ref={list}
        data={SLIDES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(s) => s.title}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        renderItem={({ item }) => (
          <View style={{ width, paddingHorizontal: 30, paddingTop: 28, alignItems: 'center', gap: 14 }}>
            {item.icon && (
              <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: UI.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={item.icon} size={32} color={DEEP} />
              </View>
            )}
            <Text style={{ fontSize: 28, fontWeight: '800', color: UI.ink, textAlign: 'center', lineHeight: 34 }}>{t(item.title)}</Text>
            <Text style={{ fontSize: 17, color: UI.muted, textAlign: 'center', lineHeight: 24 }}>{t(item.text)}</Text>
          </View>
        )}
      />

      <SafeAreaView edges={['bottom']} style={{ paddingHorizontal: 22, paddingBottom: 12, gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 6 }}>
          {SLIDES.map((s, i) => (
            <Pressable key={s.title} accessibilityRole="button" accessibilityLabel={`${i + 1}`} hitSlop={8}
              onPress={() => { list.current?.scrollToIndex({ index: i }); setPage(i); }}
              style={{ width: i === page ? 22 : 8, height: 8, borderRadius: 4, backgroundColor: i === page ? UI.green : UI.line }} />
          ))}
        </View>
        {last ? (
          <>
            <Button label={t('Sign up as a technician')} icon="person-add-outline" onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signup' } })} />
            <Button label={t('I already have an account')} variant="secondary" onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signin' } })} />
          </>
        ) : (
          <>
            <Button label={t('Next')} icon="arrow-forward" onPress={() => { list.current?.scrollToIndex({ index: page + 1 }); setPage(page + 1); }} />
            <Button label={t('I already have an account')} variant="ghost" onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signin' } })} />
          </>
        )}
      </SafeAreaView>
    </View>
  );
}
