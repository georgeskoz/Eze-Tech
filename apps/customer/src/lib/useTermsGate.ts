import { t } from '@eze/client';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Alert } from 'react-native';
import { api, supabase } from './supabase';

/**
 * A phone number that already has an account just signs in (same code by text, then straight to home).
 * A number that belongs to a technician account is signed out here with a clear message, because
 * technicians use the Eze Tech Pro app.
 */
async function wrongApp(): Promise<boolean> {
  const me = await api.me.get();
  if (me.role !== 'technician') return false;
  await supabase.auth.signOut();
  Alert.alert(
    t('This number is a technician account'),
    t('Please sign in with the Eze Tech Pro app, or use another phone number to book help.'),
  );
  return true;
}

/** On the home screen: the terms first (until the current version is accepted), then sign-up (Personal or Business) if not finished. */
export function useTermsGate() {
  useEffect(() => {
    wrongApp()
      .then(async (wrong) => {
        if (wrong) return;
        const s = await api.legal.status();
        if (!s.accepted) return router.replace('/terms');
        const me = await api.me.get();
        if (!me.account_type) router.replace('/sign-up');
      })
      .catch(() => {});
  }, []);
}
