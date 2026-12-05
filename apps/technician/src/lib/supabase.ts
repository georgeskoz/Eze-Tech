import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { createApi } from '@eze/client';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const supabase = createClient(url, anonKey, {
  auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
});

export const api = createApi(process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000', async () => {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
});
