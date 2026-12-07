import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { SQL } from '../common/tokens.js';

export type SignalKind = 'email' | 'device' | 'card' | 'address' | 'name_postal' | 'gst_hst' | 'qst';

const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const postal = (p: string | null | undefined) => (p ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Same mailbox written differently counts as the same: case, "+tags", and dots in Gmail addresses. */
export function normalizeEmail(email: string): string {
  const [user = '', domain = ''] = email.trim().toLowerCase().split('@');
  let u = user.split('+')[0] ?? '';
  const d = domain === 'googlemail.com' ? 'gmail.com' : domain;
  if (d === 'gmail.com') u = u.replace(/\./g, '');
  return `${u}@${d}`;
}

/** Street number + postal/ZIP code ("123 Main St, K1A 0B1" and "123 Main Street, k1a0b1" match). */
export function normalizeAddress(street: string | null | undefined, postalCode: string | null | undefined): string | null {
  const num = (street ?? '').match(/\d+[A-Za-z]?/)?.[0]?.toUpperCase();
  const pc = postal(postalCode);
  return num && pc.length >= 5 ? `${num}|${pc}` : null;
}

export function normalizeNamePostal(first: string | null | undefined, last: string | null | undefined, postalCode: string | null | undefined): string | null {
  const name = `${first ?? ''}${last ?? ''}`.normalize('NFD').replace(/[^\p{L}]/gu, '').toLowerCase();
  const pc = postal(postalCode);
  return name.length >= 3 && pc.length >= 5 ? `${name}|${pc}` : null;
}

/**
 * Repeat-account checks. Each account leaves hashed "signals" (email, phone id, card fingerprint, home address,
 * name + postal code, GST/HST and QST numbers). When an account shares one with a blocked or suspended account,
 * a match is flagged for an admin. Nothing is blocked automatically. Every call is best effort: a failure here is
 * logged and never stops sign-up, payment or the admin action that triggered it.
 */
@Injectable()
export class RepeatAccountsService {
  private readonly log = new Logger('RepeatAccounts');
  constructor(@Inject(SQL) private readonly sql: Sql) {}

  async record(userId: string, signals: { kind: SignalKind; value: string | null | undefined }[]) {
    const rows = signals.filter((s) => s.value && s.value.trim()).map((s) => ({ kind: s.kind, h: hash(`${s.kind}:${s.value!.trim()}`) }));
    if (!rows.length) return;
    try {
      for (const r of rows) {
        await this.sql`insert into public.account_signals (user_id, kind, value_hash) values (${userId}::uuid, ${r.kind}, ${r.h})
                       on conflict (user_id, kind, value_hash) do update set last_seen_at = now()`;
      }
      await this.matchNewAccount(userId);
    } catch (e) {
      this.log.error(JSON.stringify({ evt: 'repeat_record_failed', userId, reason: (e as Error).message }));
    }
  }

  /** Re-reads what the account has saved (email, names, addresses, tax numbers) and records it. */
  async refreshProfile(userId: string) {
    try {
      const [p] = await this.sql<{ email: string | null; first_name: string | null; last_name: string | null }[]>`
        select email, first_name, last_name from public.profiles where id = ${userId}::uuid`;
      if (!p) return;
      const [t] = await this.sql<{ home_street: string | null; home_postal_code: string | null; gst_hst_number: string | null; qst_number: string | null }[]>`
        select home_street, home_postal_code, gst_hst_number, qst_number from public.technicians where id = ${userId}::uuid`;
      const places = await this.sql<{ street: string | null; postal_code: string | null }[]>`
        select street, postal_code from public.customer_addresses where customer_id = ${userId}::uuid and postal_code is not null
        union all
        select street, postal_code from public.organizations where created_by = ${userId}::uuid and postal_code is not null`;
      if (t?.home_postal_code) places.push({ street: t.home_street, postal_code: t.home_postal_code });
      await this.record(userId, [
        { kind: 'email', value: p.email ? normalizeEmail(p.email) : null },
        ...places.map((a) => ({ kind: 'address' as const, value: normalizeAddress(a.street, a.postal_code) })),
        ...places.map((a) => ({ kind: 'name_postal' as const, value: normalizeNamePostal(p.first_name, p.last_name, a.postal_code) })),
        { kind: 'gst_hst', value: t?.gst_hst_number ?? null },
        { kind: 'qst', value: t?.qst_number ?? null },
      ]);
    } catch (e) {
      this.log.error(JSON.stringify({ evt: 'repeat_refresh_failed', userId, reason: (e as Error).message }));
    }
  }

  /** Flags this account against every banned account it shares a signal with. */
  private async matchNewAccount(userId: string) {
    await this.sql`
      insert into public.account_matches as m (user_id, matched_user_id, kinds)
      select ${userId}::uuid, o.user_id, array_agg(distinct o.kind order by o.kind)
      from public.account_signals s
      join public.account_signals o on o.kind = s.kind and o.value_hash = s.value_hash and o.user_id <> s.user_id
      join public.profiles bp on bp.id = o.user_id and bp.banned_at is not null
      join public.profiles me on me.id = s.user_id and me.banned_at is null
      where s.user_id = ${userId}::uuid
      group by o.user_id
      on conflict (user_id, matched_user_id) do update
        set kinds = excluded.kinds, updated_at = now(),
            -- "Not the same person" is asked again only when something new is shared.
            status = case when m.status = 'not_same' and not (excluded.kinds <@ m.kinds) then 'open' else m.status end
        where m.kinds is distinct from excluded.kinds`;
  }

  /** An admin blocked or suspended this account: remember it, and flag every other account sharing its signals. */
  async banned(userId: string) {
    try {
      await this.sql`update public.profiles set banned_at = coalesce(banned_at, now()) where id = ${userId}::uuid`;
      const others = await this.sql<{ user_id: string }[]>`
        select distinct o.user_id from public.account_signals s
        join public.account_signals o on o.kind = s.kind and o.value_hash = s.value_hash and o.user_id <> s.user_id
        where s.user_id = ${userId}::uuid`;
      for (const o of others) await this.matchNewAccount(o.user_id);
    } catch (e) {
      this.log.error(JSON.stringify({ evt: 'repeat_ban_failed', userId, reason: (e as Error).message }));
    }
  }

  /** Unblocked or reinstated: no longer a reason to flag others. */
  async unbanned(userId: string) {
    await this.sql`update public.profiles set banned_at = null where id = ${userId}::uuid`;
    await this.sql`delete from public.account_matches where matched_user_id = ${userId}::uuid and status = 'open'`;
  }

  async hasOpenMatch(userId: string) {
    const [r] = await this.sql`select 1 from public.account_matches where user_id = ${userId}::uuid and status = 'open' limit 1`;
    return !!r;
  }

  /** Someone deleted their own account: their signals go too, unless the account was banned (kept to stop a comeback). */
  async forget(userId: string) {
    await this.sql`delete from public.account_signals s using public.profiles p
                   where p.id = s.user_id and s.user_id = ${userId}::uuid and p.banned_at is null`;
  }
}
