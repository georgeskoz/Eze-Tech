import { BRAND, t } from '@eze/client';
import { Redirect, Stack, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { initLang, useLang, useSyncLangToAccount } from '@/lib/i18n';
import { usePushTaps } from '@/lib/push';
import { useReportDevice } from '@/lib/reportDevice';
import { UI } from '@/lib/ui';
import { useSession } from '@/lib/useSession';

export default function RootLayout() {
  const session = useSession();
  const segments = useSegments();
  usePushTaps(!!session);
  useReportDevice(!!session);
  const [langReady, setLangReady] = useState(false);
  useEffect(() => {
    void initLang().finally(() => setLangReady(true));
  }, []);
  const lang = useLang();
  useSyncLangToAccount(!!session);
  if (session === undefined || !langReady) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={BRAND.green} />
      </View>
    );
  }
  const signedOutScreen = segments[0] === 'sign-in' || segments[0] === 'welcome';
  if (!session && !signedOutScreen) return <Redirect href="/welcome" />;
  if (session && signedOutScreen) return <Redirect href="/" />;
  return (
    <>
      <StatusBar style="dark" />
      {/* Changing the language rebuilds the screens so every label switches at once. */}
      <Stack key={lang} screenOptions={{ headerTintColor: BRAND.ink, headerStyle: { backgroundColor: UI.background }, headerShadowVisible: false }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: t('Home') }} />
        <Stack.Screen name="book" options={{ headerShown: false }} />
        <Stack.Screen name="send" options={{ headerShown: false }} />
        <Stack.Screen name="package/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="job/[id]/index" options={{ headerShown: false }} />
        <Stack.Screen name="job/[id]/tech/[techId]" options={{ headerShown: false }} />
        <Stack.Screen name="chat/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="business" options={{ headerShown: false }} />
        <Stack.Screen name="contact" options={{ headerShown: false }} />
        <Stack.Screen name="welcome" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="terms" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="sign-up" options={{ headerShown: false, gestureEnabled: false }} />
      </Stack>
    </>
  );
}
