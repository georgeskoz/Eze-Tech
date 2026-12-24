import { BRAND, t } from '@eze/client';
import { Redirect, Stack, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { DEEP, MarkBadge } from '@/lib/brand';
import { initLang, useLang, useSyncLangToAccount } from '@/lib/i18n';
import { usePushTaps } from '@/lib/push';
import { useReportDevice } from '@/lib/reportDevice';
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
      // Same look as the splash screen, so the app opens without a white flash.
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: DEEP, gap: 24 }}>
        <StatusBar style="light" />
        <MarkBadge size={110} />
        <ActivityIndicator color={BRAND.yellow} />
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
      <Stack key={lang} screenOptions={{ headerTintColor: BRAND.ink, headerStyle: { backgroundColor: BRAND.background }, headerShadowVisible: false }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: t('Home') }} />
        <Stack.Screen name="job/[id]/index" options={{ headerShown: false }} />
        <Stack.Screen name="job/[id]/report" options={{ headerShown: false }} />
        <Stack.Screen name="job/[id]/hand-back" options={{ headerShown: false }} />
        <Stack.Screen name="chat/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="payouts" options={{ headerShown: false }} />
        <Stack.Screen name="contact" options={{ headerShown: false }} />
        <Stack.Screen name="terms" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="welcome" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
      </Stack>
    </>
  );
}
