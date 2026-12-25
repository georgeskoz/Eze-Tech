-- Admin portal: support cases, disputes opened by an admin, and the exact amounts behind the payouts and accounting pages.
-- Only adds things; safe to run while the apps are in use. Run it BEFORE the server that uses it goes live.
--
-- Rollback:
--   drop table public.support_case_events; drop table public.support_cases; drop sequence public.support_case_number_seq;
--   alter table public.job_disputes drop column opened_by_admin, drop column refund_card_cents,
--     drop column payout_reversed_cents, drop column refunded_at;
--   alter table public.payments drop column transfer_attempt, drop column transferred_at;

-- ---------- support cases ----------
-- Anything that isn't a dispute about a finished job: login trouble, billing questions, complaints, ideas...
create sequence if not exists public.support_case_number_seq start 1001;
create table if not exists public.support_cases (
  id uuid primary key default gen_random_uuid(),
  number int not null unique default nextval('public.support_case_number_seq'),
  subject text not null check (char_length(btrim(subject)) between 3 and 200),
  category text not null default 'other' check (category in ('booking', 'payment', 'technician', 'account', 'app', 'other')),
  priority text not null default 'normal' check (priority in ('normal', 'urgent')),
  status text not null default 'open' check (status in ('open', 'closed')),
  -- Who it is about: an Eze-Tech account when there is one, otherwise the contact the admin typed.
  requester_id uuid references public.profiles (id) on delete set null,
  contact text check (char_length(contact) <= 200),
  job_id uuid references public.jobs (id) on delete set null,
  opened_by uuid references public.profiles (id) on delete set null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint support_cases_closed_has_date check ((status = 'closed') = (closed_at is not null))
);
create index if not exists support_cases_status_idx on public.support_cases (status, updated_at desc);
create index if not exists support_cases_requester_idx on public.support_cases (requester_id);
create index if not exists support_cases_job_idx on public.support_cases (job_id);

-- What happened on a case, oldest first: opened, notes, closed, reopened. Never edited.
create table if not exists public.support_case_events (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.support_cases (id) on delete cascade,
  kind text not null check (kind in ('opened', 'note', 'closed', 'reopened')),
  body text not null check (char_length(btrim(body)) between 3 and 4000),
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists support_case_events_case_idx on public.support_case_events (case_id, id);

-- Admins only, through the API. Nobody reads or writes these from the apps.
alter table public.support_cases enable row level security;
alter table public.support_case_events enable row level security;
revoke all on public.support_cases, public.support_case_events from anon, authenticated;
revoke all on sequence public.support_case_number_seq from anon, authenticated;

-- ---------- disputes ----------
alter table public.job_disputes
  -- Set when an admin opened it for the customer or technician (they phoned or emailed).
  add column if not exists opened_by_admin uuid references public.profiles (id),
  -- What really moved for a refund, and when: back to the card (tax included), and out of the technician's payout.
  add column if not exists refund_card_cents int check (refund_card_cents >= 0),
  add column if not exists payout_reversed_cents int check (payout_reversed_cents >= 0),
  add column if not exists refunded_at timestamptz;
-- Refunds already made, on jobs with a single refund (the only case where the amounts are certain).
update public.job_disputes d
   set refund_card_cents = p.refunded_cents, payout_reversed_cents = p.transfer_reversed_cents, refunded_at = d.resolved_at
  from public.payments p
 where p.job_id = d.job_id and d.refund_status = 'done' and d.refund_card_cents is null
   and (select count(*) from public.job_disputes x where x.job_id = d.job_id and x.refund_status = 'done') = 1;
create index if not exists job_disputes_refunded_idx on public.job_disputes (refunded_at) where refunded_at is not null;

-- ---------- payouts ----------
alter table public.payments
  add column if not exists transferred_at timestamptz,
  -- Goes up when Stripe refuses a payout, so that trying again is a new request and not a replay of the refusal.
  add column if not exists transfer_attempt int not null default 0;
update public.payments set transferred_at = updated_at where transfer_status = 'done' and stripe_transfer_id is not null and transferred_at is null;
create index if not exists payments_technician_idx on public.payments (technician_id);
create index if not exists invoices_issued_idx on public.invoices (issued_at);
