import { router } from 'expo-router';
import { useEffect } from 'react';
import { api } from './supabase';

/** Sends the user to the terms screen until they accept the current terms and privacy policy. */
export function useTermsGate() {
  useEffect(() => {
    api.legal
      .status()
      .then((s) => {
        if (!s.accepted) router.replace('/terms');
      })
      .catch(() => {});
  }, []);
}
