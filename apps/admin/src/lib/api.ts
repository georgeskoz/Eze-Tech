'use client';
import { createApi } from '@eze/client';
import { supabase } from '@/lib/supabase';

/** The Eze Tech API, called with the signed-in admin's token (the API checks the admin role itself). */
export const api = createApi(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000', async () => {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
});
