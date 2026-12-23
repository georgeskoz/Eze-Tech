import { t } from '@eze/client';
import { Stack } from 'expo-router';
import { UI } from '@/lib/ui';

/** The step-by-step request screens. */
export default function BookLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: UI.background } }}>
      <Stack.Screen name="services" options={{ title: t('Choose a service') }} />
      <Stack.Screen name="issues" options={{ title: t("What's going on?") }} />
      <Stack.Screen name="fixes" options={{ title: t('Suggested solutions') }} />
      <Stack.Screen name="details" options={{ title: t('Where and how') }} />
      <Stack.Screen name="review" options={{ title: t('Review and pay') }} />
    </Stack>
  );
}
