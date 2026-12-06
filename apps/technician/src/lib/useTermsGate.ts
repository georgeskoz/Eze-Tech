import { router } from 'expo-router';
import { useEffect } from 'react';
import { api } from './supabase';

let onboardingShown = false;

/**
 * On the home screen: first the terms (until the current version is accepted), then, once per app launch, the
 * step-by-step sign-up for technicians who have not sent their profile for review yet.
 */
export function useTermsGate() {
  useEffect(() => {
    api.legal
      .status()
      .then(async (s) => {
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
