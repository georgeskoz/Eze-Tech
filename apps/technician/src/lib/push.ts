import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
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
    // Loud channel for 30-second job offers. Android lets the user turn it down; the app asks them not to.
    await Notifications.setNotificationChannelAsync('ring', {
      name: 'Job offers (30-second ring)',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      vibrationPattern: [0, 800, 400, 800, 400, 800],
      enableVibrate: true,
      bypassDnd: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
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
  await api.devices.register({ token, platform: Platform.OS === 'ios' ? 'ios' : 'android', app: 'technician', ringCapable: true });
  registeredToken = token;
  return token;
}

/** Call before signing out, so this phone stops getting the previous person's notifications. */
export async function unregisterPush() {
  if (!registeredToken) return;
  await api.devices.remove(registeredToken).catch(() => {});
  registeredToken = null;
}
