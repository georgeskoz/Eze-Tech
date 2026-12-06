import { router } from 'expo-router';
import { useEffect } from 'react';
import { api } from './supabase';

/** On the home screen: the terms first (until the current version is accepted), then the customer's name if missing. */
export function useTermsGate() {
  useEffect(() => {
    api.legal
      .status()
      .then(async (s) => {
        if (!s.accepted) return router.replace('/terms');
        const me = await api.me.get();
        if (!me.full_name || me.full_name.trim().length < 2) router.replace('/your-name');
      })
      .catch(() => {});
  }, []);
}
