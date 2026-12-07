import * as Application from 'expo-application';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { api } from './supabase';

/**
 * Once per sign-in, tells the server which phone this is (Android ID or iOS identifier for vendor), so a blocked
 * person who signs up again with a new number on the same phone can be flagged for review. The server keeps only a
 * one-way hash. Best effort: nothing happens if it fails.
 */
export function useReportDevice(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn || (Platform.OS !== 'android' && Platform.OS !== 'ios')) return;
    void (async () => {
      const id = Platform.OS === 'android' ? Application.getAndroidId() : await Application.getIosIdForVendorAsync();
      if (id) await api.me.reportDevice({ deviceId: id, platform: Platform.OS as 'android' | 'ios' });
    })().catch(() => {});
  }, [signedIn]);
}
