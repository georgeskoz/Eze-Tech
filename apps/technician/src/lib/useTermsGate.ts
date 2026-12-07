import { t } from '@eze/client';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Alert } from 'react-native';
import { api, supabase } from './supabase';

let onboardingShown = false;

/**
 * A phone number that already has an account just signs in (same code by text, then straight to home).
 * A number that belongs to a customer account is signed out here with a clear message, because customers
 * use the Eze Tech app.
 */
async function wrongApp(): Promise<boolean> {
  const me = await api.me.get();
  if (me.role === 'technician') return false;
  await supabase.auth.signOut();
  Alert.alert(
    t('This number is a customer account'),
    t('Please use the Eze Tech app to book help, or sign up as a technician with another phone number.'),
  );
  return true;
}

/**
 * On the home screen: first the terms (until the current version is accepted), then, once per app launch, the
 * step-by-step sign-up for technicians who have not sent their profile for review yet.
 */
export function useTermsGate() {
  useEffect(() => {
    wrongApp()
      .then(async (wrong) => {
        if (wrong) return;
        const s = await api.legal.status();
        if (!s.accepted) return router.replace('/terms');
        if (onboardingShown) return;
        const p = await api.technician.profile();
        if (!p.submitted_at && p.status === 'pending_review') {
          onboardingShown = true;
          router.push('/onboarding');
        }
      })
      .catch(() => {});
  }, []);
}
