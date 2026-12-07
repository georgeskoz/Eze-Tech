-- Catch people who were blocked or suspended and come back with a new phone number.
-- Every account leaves "signals": email, phone (device) id, card fingerprint from Stripe, home address,
-- name + postal code, and GST/HST or QST numbers for technicians. Only one-way hashes are stored, never the values.
-- When a new account shares a signal with a banned account (or an account gets banned and others share its signals),
-- a match is flagged for an admin to review. Nothing is blocked automatically; a technician with an open match
-- can't be approved until an admin has looked at it.
--
-- Rollback:
--   drop table public.account_matches;
--   drop table public.account_signals;
--   alter table public.profiles drop column banned_at;

-- Set when an admin blocks a customer or suspends a technician (not when someone deletes their own account).
alter table public.profiles add column if not exists banned_at timestamptz;
update public.profiles p set banned_at = coalesce(p.updated_at, now())
where p.banned_at is null and p.deleted_at is null
  and (p.is_blocked or exists (select 1 from public.technicians t where t.id = p.id and t.status = 'suspended'));

create table if not exists public.account_signals (
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('email', 'device', 'card', 'address', 'name_postal', 'gst_hst', 'qst')),
  value_hash text not null check (char_length(value_hash) = 64),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (user_id, kind, value_hash)
);
create index if not exists account_signals_value_idx on public.account_signals (kind, value_hash);
alter table public.account_signals enable row level security;
-- Server only (no policies): nobody reads the hashes from the apps or the portal.

create table if not exists public.account_matches (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  matched_user_id uuid not null references public.profiles (id) on delete cascade,
  kinds text[] not null,
  status text not null default 'open' check (status in ('open', 'same_person', 'not_same')),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  unique (user_id, matched_user_id),
  check (user_id <> matched_user_id)
);
create index if not exists account_matches_open_idx on public.account_matches (status, created_at desc);
alter table public.account_matches enable row level security;
drop policy if exists account_matches_admin_read on public.account_matches;
create policy account_matches_admin_read on public.account_matches for select to authenticated using (public.is_admin());
