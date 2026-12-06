import { t } from '@eze/client';
import { Stack } from 'expo-router';
import { UI } from '@/lib/ui';

/** The step-by-step request screens. */
export default function BookLayout() {
  return (
    <Stack screenOptions={{ headerTintColor: UI.ink, headerStyle: { backgroundColor: UI.background }, headerShadowVisible: false, headerBackTitle: t('Back') }}>
      <Stack.Screen name="services" options={{ title: t('Choose a service') }} />
      <Stack.Screen name="issues" options={{ title: t("What's going on?") }} />
      <Stack.Screen name="fixes" options={{ title: t('Suggested solutions') }} />
      <Stack.Screen name="solved" options={{ headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="details" options={{ title: t('Where and how') }} />
      <Stack.Screen name="review" options={{ title: t('Review and pay') }} />
    </Stack>
  );
}
