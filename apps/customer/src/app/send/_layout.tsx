import { t } from '@eze/client';
import { Stack } from 'expo-router';
import { UI } from '@/lib/ui';

/** The steps to send a package. */
export default function SendLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: UI.background } }}>
      <Stack.Screen name="index" options={{ title: t('Send a package') }} />
      <Stack.Screen name="spot" options={{ title: t('Where') }} />
      <Stack.Screen name="contact" options={{ title: t('Contact') }} />
      <Stack.Screen name="package" options={{ title: t('Your package') }} />
      <Stack.Screen name="speed" options={{ title: t('Delivery options') }} />
      <Stack.Screen name="review" options={{ title: t('Review and pay') }} />
      <Stack.Screen name="rules" options={{ title: t('Package rules') }} />
    </Stack>
  );
}
