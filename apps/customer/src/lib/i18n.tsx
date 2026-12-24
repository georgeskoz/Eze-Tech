import AsyncStorage from '@react-native-async-storage/async-storage';
import { BRAND, i18n, t, type Lang } from '@eze/client';
import { getLocales } from 'expo-localization';
import { useEffect, useSyncExternalStore } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api } from '@/lib/supabase';

const KEY = 'eze.lang';

/** Start in the language the person chose in the app, otherwise the phone's language (French if the phone is in French). */
export async function initLang() {
  const saved = (await AsyncStorage.getItem(KEY).catch(() => null)) as Lang | null;
  const device = getLocales()[0]?.languageCode === 'fr' ? 'fr' : 'en';
  i18n.set(saved === 'fr' || saved === 'en' ? saved : device);
}

/** Re-renders when the language changes. */
export function useLang(): Lang {
  return useSyncExternalStore(i18n.subscribe, i18n.get, i18n.get);
}

/** Change the app language, remember it on this phone, and save it to the account so notifications match. */
export async function setLang(lang: Lang) {
  i18n.set(lang);
  await AsyncStorage.setItem(KEY, lang).catch(() => {});
  await api.me.update({ locale: lang }).catch(() => {});
}

/** Once signed in, tell the server which language this person reads, for their notifications. */
export function useSyncLangToAccount(signedIn: boolean) {
  const lang = useLang();
  useEffect(() => {
    if (!signedIn) return;
    api.me.get().then((me) => (me.locale !== lang ? api.me.update({ locale: lang }) : null)).catch(() => {});
  }, [signedIn, lang]);
}

export function LanguagePicker() {
  const lang = useLang();
  const option = (value: Lang, label: string) => (
    <Pressable
      key={value}
      accessibilityRole="button"
      accessibilityState={{ selected: lang === value }}
      onPress={() => void setLang(value)}
      style={{
        paddingVertical: 10, paddingHorizontal: 16, borderRadius: 99, borderWidth: 1,
        borderColor: lang === value ? '#1E5A3A' : '#E1E8E2', backgroundColor: lang === value ? '#1E5A3A' : BRAND.surface,
      }}
    >
      <Text style={{ fontWeight: '700', color: lang === value ? '#fff' : BRAND.ink }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', gap: 8 }} accessibilityLabel={t('Language')}>
      {option('en', 'English')}
      {option('fr', 'Français')}
    </View>
  );
}
