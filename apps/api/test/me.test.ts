import { describe, expect, it } from 'vitest';
import { purgeFromSupabase } from '../src/me/me.controller.js';

describe('purgeFromSupabase', () => {
  it('does nothing without server credentials', async () => {
    const calls: string[] = [];
    const r = await purgeFromSupabase('u1', ['u1/id.pdf'], {}, (async (u: string) => { calls.push(u); return new Response(null); }) as typeof fetch);
    expect(r).toEqual({ purged: false });
    expect(calls).toEqual([]);
  });

  it('removes the private files, then soft-deletes the sign-in', async () => {
    const calls: { url: string; method?: string; body?: string; auth?: string }[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method, body: init?.body as string, auth: (init?.headers as Record<string, string>).Authorization });
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    await purgeFromSupabase('u1', ['u1/id.pdf', 'u1/police.pdf'], { SUPABASE_URL: 'https://x.supabase.co/', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fake);
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['DELETE', 'https://x.supabase.co/storage/v1/object/technician-documents'],
      ['DELETE', 'https://x.supabase.co/auth/v1/admin/users/u1'],
    ]);
    expect(JSON.parse(calls[0]!.body!)).toEqual({ prefixes: ['u1/id.pdf', 'u1/police.pdf'] });
    expect(JSON.parse(calls[1]!.body!)).toEqual({ should_soft_delete: true });
    expect(calls[1]!.auth).toBe('Bearer k');
  });

  it('reports a failed delete so support can follow up', async () => {
    const fake = (async () => new Response('no', { status: 500 })) as unknown as typeof fetch;
    await expect(purgeFromSupabase('u1', [], { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fake)).rejects.toThrow('auth delete failed (500)');
  });
});
