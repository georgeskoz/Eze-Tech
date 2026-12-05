import { BRAND } from '@eze/client';
import { Redirect, Stack, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { usePushTaps } from '@/lib/push';
import { useSession } from '@/lib/useSession';

export default function RootLayout() {
  const session = useSession();
  const segments = useSegments();
  usePushTaps(!!session);
  if (session === undefined) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={BRAND.green} />
      </View>
    );
  }
  const onSignIn = segments[0] === 'sign-in';
  if (!session && !onSignIn) return <Redirect href="/sign-in" />;
  if (session && onSignIn) return <Redirect href="/" />;
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerTintColor: BRAND.ink, headerStyle: { backgroundColor: BRAND.background } }} />
    </>
  );
}
