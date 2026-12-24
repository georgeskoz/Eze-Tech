import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { api } from '@/lib/supabase';

// Show pushes as banners even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

let registeredToken: string | null = null;

/**
 * Ask for notification permission and register this phone with the API. Needs a real phone and the Expo (EAS)
 * project id in app.json (extra.eas.projectId); without it this quietly does nothing.
 */
export async function registerForPush(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Job updates', importance: Notifications.AndroidImportance.HIGH });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return null;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) {
    console.warn('Push notifications are off: no EAS project id in app.json yet.');
    return null;
  }
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api.devices.register({ token, platform: Platform.OS === 'ios' ? 'ios' : 'android', app: 'customer', ringCapable: false });
  registeredToken = token;
  return token;
}

/** Call before signing out, so this phone stops getting the previous person's notifications. */
export async function unregisterPush() {
  if (!registeredToken) return;
  await api.devices.remove(registeredToken).catch(() => {});
  registeredToken = null;
}

/** Tapping a notification opens the right screen: a chat message opens the chat, anything else opens the job. */
export function usePushTaps(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn || Platform.OS === 'web') return;
    const open = (data: Record<string, unknown> | undefined) => {
      const jobId = typeof data?.jobId === 'string' ? data.jobId : null;
      if (!jobId) return;
      if (data?.type === 'chat') router.push({ pathname: '/chat/[id]', params: { id: jobId } });
      else if (data?.type === 'package') router.push({ pathname: '/package/[id]', params: { id: jobId } });
      else router.push({ pathname: '/job/[id]', params: { id: jobId } });
    };
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      Notifications.clearLastNotificationResponse();
      open(last.notification.request.content.data);
    }
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification.request.content.data));
    return () => sub.remove();
  }, [signedIn]);
}
