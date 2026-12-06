import { router } from 'expo-router';
import { useEffect } from 'react';
import { api } from './supabase';

/** On the home screen: the terms first (until the current version is accepted), then sign-up (Personal or Business) if not finished. */
export function useTermsGate() {
  useEffect(() => {
    api.legal
      .status()
      .then(async (s) => {
        if (!s.accepted) return router.replace('/terms');
        const me = await api.me.get();
        if (!me.account_type) router.replace('/sign-up');
      })
      .catch(() => {});
  }, []);
}
