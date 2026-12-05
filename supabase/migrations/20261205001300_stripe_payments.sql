-- Card payments and technician payouts through Stripe (test mode first).
-- Flow: the customer's card is authorized (held, not charged) when they book; it is charged when they confirm the job
-- is done; the technician's 70% share is then sent to their Stripe account. Cancelled or expired jobs release the hold.
-- Stripe holds every card and bank detail; this database only keeps Stripe ids and amounts.

-- ---------- who is who at Stripe ----------
alter table public.profiles
  add column stripe_customer_id text unique;

alter table public.technicians
  -- stripe_account_id already exists (core schema). True once Stripe says the account can receive transfers.
  add column payouts_ready boolean not null default false,
  add column payouts_checked_at timestamptz;
create unique index technicians_stripe_account_idx on public.technicians (stripe_account_id) where stripe_account_id is not null;

-- ---------- one payment per job ----------
alter table public.payments
  add column customer_id uuid references public.profiles (id),
  add column subtotal_cents int not null default 0 check (subtotal_cents >= 0),
  add column tax_cents int not null default 0 check (tax_cents >= 0),
  add column stripe_charge_id text,
  add column authorized_at timestamptz,
  add column captured_at timestamptz,
  add column released_at timestamptz,
  -- The technician's share (70% of the pre-tax price, from the invoice), sent once the card is charged.
  add column technician_id uuid references public.technicians (id),
  add column transfer_amount_cents int check (transfer_amount_cents >= 0),
  add column stripe_transfer_id text,
  add column transfer_status text not null default 'none'
    check (transfer_status in ('none', 'waiting', 'done', 'failed')),
  add column transfer_reversed_cents int not null default 0 check (transfer_reversed_cents >= 0),
  add column refunded_cents int not null default 0 check (refunded_cents >= 0),
  add column last_error text;
alter table public.payments add constraint payments_job_id_key unique (job_id);
alter table public.payments add constraint payments_status_check
  check (status in ('requires_payment', 'authorized', 'captured', 'released', 'failed', 'refunded', 'partially_refunded'));
create index payments_followup_idx on public.payments (status, transfer_status);

-- A failed card capture or refund needs a person; 'released' = hold cancelled, nothing charged.
alter type public.payment_status add value if not exists 'released';
alter type public.payment_status add value if not exists 'partially_refunded';

-- ---------- refunds from "report a problem" ----------
alter table public.job_disputes
  add column stripe_refund_id text,
  add column refund_error text;
alter table public.job_disputes drop constraint if exists job_disputes_refund_status_check;
alter table public.job_disputes add constraint job_disputes_refund_status_check
  check (refund_status in ('none', 'pending', 'done', 'failed'));

-- ---------- Stripe webhook events already handled (so a retried event is applied once) ----------
create table public.stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
revoke all on public.stripe_events from anon, authenticated;

-- Nobody writes payments from the apps; the API (service connection) does. Reading stays as before (job parties, admins).
revoke insert, update, delete on public.payments from anon, authenticated;
