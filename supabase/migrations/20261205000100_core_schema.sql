-- Eze-Tech core schema: users, technicians, skills, jobs, offers, reviews.
-- Runs on Supabase Postgres. Placeholders marked TODO(georges).

create extension if not exists postgis with schema extensions;
create extension if not exists vector with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------- enums ----------
create type public.user_role as enum ('customer', 'technician', 'admin');
create type public.technician_status as enum ('pending_review', 'approved', 'suspended', 'rejected');
create type public.verification_status as enum ('not_started', 'pending', 'passed', 'failed');
create type public.job_status as enum (
  'draft', 'searching', 'offered', 'accepted', 'en_route', 'arrived', 'in_progress',
  'pending_completion', 'completed', 'paid', 'reviewed', 'cancelled', 'expired'
);
create type public.match_mode as enum ('customer_pick', 'auto');
create type public.offer_status as enum ('ringing', 'accepted', 'declined', 'expired', 'withdrawn');
create type public.device_platform as enum ('ios', 'android', 'web');
-- Where the work happens: at the customer's address, or remotely (screen sharing / remote desktop).
create type public.delivery_mode as enum ('onsite', 'remote');
create type public.payment_status as enum ('unpaid', 'authorized', 'captured', 'refunded', 'failed');

-- ---------- helpers ----------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------- people ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'customer',
  full_name text,
  phone text,
  email text,
  avatar_url text,
  locale text not null default 'en',
  is_blocked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and not is_blocked);
$$;

-- New auth users get a profile. Only 'customer' or 'technician' can come from sign-up metadata; admins are promoted by hand.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  requested text := coalesce(new.raw_user_meta_data ->> 'role', 'customer');
begin
  insert into public.profiles (id, role, full_name, phone, email)
  values (
    new.id,
    case when requested = 'technician' then 'technician'::public.user_role else 'customer'::public.user_role end,
    new.raw_user_meta_data ->> 'full_name',
    new.phone,
    new.email
  );
  if requested = 'technician' then
    insert into public.technicians (id) values (new.id);
  end if;
  return new;
end $$;

-- ---------- catalog ----------
create table public.service_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  icon text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.skills (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.service_categories (id) on delete cascade,
  slug text not null unique,
  name text not null,
  is_active boolean not null default true
);
create index skills_category_idx on public.skills (category_id);

-- A bookable issue, e.g. "Windows 10 install with updates". Its flat price depends on the market (see service_prices).
create table public.services (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.service_categories (id) on delete restrict,
  slug text not null unique,
  name text not null,
  description text,
  delivery_modes public.delivery_mode[] not null default '{onsite}' check (cardinality(delivery_modes) > 0),
  required_skill_ids uuid[] not null default '{}',
  estimated_minutes int,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index services_category_idx on public.services (category_id, sort_order);

-- Markets: a city (Ottawa, Gatineau, Los Angeles...) or a whole country as the fallback. A customer is served by the
-- market they are standing in right now, so someone from Ottawa visiting LA gets LA technicians at LA prices.
create table public.markets (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  kind text not null check (kind in ('city', 'country')),
  country_code char(2) not null,
  region text,
  currency text not null,
  timezone text,
  center extensions.geography(point, 4326),
  radius_km numeric(6, 1),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint markets_city_has_area check (kind = 'country' or (center is not null and radius_km > 0))
);
create unique index markets_one_country_row on public.markets (country_code) where kind = 'country';
create index markets_center_gix on public.markets using gist (center);

-- Flat price of a service in a market, in that market's currency: the same however long the job takes.
-- City price wins; otherwise the country price; with neither, the service isn't offered there.
create table public.service_prices (
  service_id uuid not null references public.services (id) on delete cascade,
  market_id uuid not null references public.markets (id) on delete cascade,
  price_cents int not null check (price_cents >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (service_id, market_id)
);

-- Which market is this point in? Nearest active city whose area covers it, else the country (from the device's
-- reverse-geocoded country code).
create or replace function public.resolve_market(p_lat double precision, p_lng double precision, p_country_code text default null)
returns public.markets
language sql stable set search_path = public, extensions as $$
  select * from public.markets where id = (
    select id from (
      select m.id, 0 as pri, st_distance(m.center, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography) as d
      from public.markets m
      where m.kind = 'city' and m.is_active and p_lat is not null
        and st_dwithin(m.center, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, m.radius_km * 1000)
      union all
      select m.id, 1 as pri, 0 as d
      from public.markets m
      where m.kind = 'country' and m.is_active and m.country_code = upper(p_country_code)
    ) x
    order by pri, d
    limit 1
  );
$$;

-- Price of a service at a market (city price, else that country's price).
create or replace function public.service_price(p_service_id uuid, p_market_id uuid)
returns table (price_cents int, currency text, priced_market_id uuid)
language sql stable set search_path = public as $$
  select sp.price_cents, m.currency, sp.market_id
  from public.markets target
  join public.service_prices sp on sp.service_id = p_service_id
  join public.markets m on m.id = sp.market_id
  where target.id = p_market_id
    and (sp.market_id = target.id or (m.kind = 'country' and m.country_code = target.country_code))
  order by (sp.market_id = target.id) desc
  limit 1;
$$;

-- Platform-wide settings the admin controls (commission, etc.).
create table public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- ---------- technicians ----------
create table public.technicians (
  id uuid primary key references public.profiles (id) on delete cascade,
  status public.technician_status not null default 'pending_review',
  bio text,
  -- Prices are fixed per service by the admin, so technicians don't set their own rates.
  offers_onsite boolean not null default true,
  offers_remote boolean not null default false,
  service_radius_km numeric(5, 1) not null default 25 check (service_radius_km > 0 and service_radius_km <= 200),
  is_online boolean not null default false,
  last_location extensions.geography(point, 4326),
  last_location_at timestamptz,
  ring_permission_granted boolean not null default false,
  -- reputation (maintained by triggers)
  rating_avg numeric(3, 2),
  rating_count int not null default 0,
  offers_received int not null default 0,
  offers_accepted int not null default 0,
  offers_declined int not null default 0,
  offers_expired int not null default 0,
  jobs_completed int not null default 0,
  jobs_cancelled_by_tech int not null default 0,
  last_offer_at timestamptz,
  -- trust & payouts (Phase 3; Stripe holds bank details, never us)
  stripe_account_id text,
  identity_status public.verification_status not null default 'not_started',
  background_check_status public.verification_status not null default 'not_started',
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger services_updated_at before update on public.services
  for each row execute function public.set_updated_at();
create trigger technicians_updated_at before update on public.technicians
  for each row execute function public.set_updated_at();
create index technicians_location_gix on public.technicians using gist (last_location);
create index technicians_dispatchable_idx on public.technicians (status, is_online) where status = 'approved' and is_online;

create table public.technician_skills (
  technician_id uuid not null references public.technicians (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  proficiency smallint not null default 2 check (proficiency between 1 and 3),
  verified boolean not null default false,
  primary key (technician_id, skill_id)
);
create index technician_skills_skill_idx on public.technician_skills (skill_id);

-- Now that technicians exists, attach the sign-up trigger.
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- customers ----------
create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  label text,
  address_text text not null,
  location extensions.geography(point, 4326) not null,
  created_at timestamptz not null default now()
);
create index customer_addresses_customer_idx on public.customer_addresses (customer_id);

-- ---------- jobs ----------
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id),
  category_id uuid references public.service_categories (id),
  service_id uuid references public.services (id),
  -- Market where the customer was when they asked for help; decides price, currency and which techs are local.
  market_id uuid references public.markets (id),
  delivery_mode public.delivery_mode not null default 'onsite',
  -- Flat price for this market copied when the job is created; later price changes don't affect it.
  price_cents int check (price_cents >= 0),
  currency text not null default 'cad',
  -- Card only, through the app (Stripe). Technicians never collect cash.
  payment_status public.payment_status not null default 'unpaid',
  title text not null check (char_length(title) between 3 and 140),
  description text,
  ai_summary text,
  ai_self_help_shown boolean not null default false,
  required_skill_ids uuid[] not null default '{}',
  status public.job_status not null default 'draft',
  match_mode public.match_mode not null default 'auto',
  address_text text,
  location extensions.geography(point, 4326),
  assigned_technician_id uuid references public.technicians (id),
  offer_attempts int not null default 0,
  scheduled_for timestamptz,
  cancel_reason text,
  cancelled_by uuid references public.profiles (id),
  embedding extensions.vector(1024),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  accepted_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  constraint jobs_onsite_needs_location check (delivery_mode = 'remote' or location is not null)
);
create trigger jobs_updated_at before update on public.jobs
  for each row execute function public.set_updated_at();
create index jobs_customer_idx on public.jobs (customer_id, created_at desc);
create index jobs_technician_idx on public.jobs (assigned_technician_id, created_at desc);
create index jobs_open_idx on public.jobs (status) where status in ('searching', 'offered');
create index jobs_location_gix on public.jobs using gist (location);

create table public.job_status_history (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.jobs (id) on delete cascade,
  from_status public.job_status,
  to_status public.job_status not null,
  actor_id uuid,
  note text,
  created_at timestamptz not null default now()
);
create index job_status_history_job_idx on public.job_status_history (job_id, created_at);

-- ---------- offers (the 30-second ring) ----------
create table public.job_offers (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  technician_id uuid not null references public.technicians (id),
  status public.offer_status not null default 'ringing',
  rank int,
  score numeric(6, 4),
  eta_minutes int,
  distance_m int,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  decline_reason text,
  unique (job_id, technician_id)
);
-- At most one live ring per job, and a tech can only be ringing for one job at a time.
create unique index job_offers_one_ringing_per_job on public.job_offers (job_id) where status = 'ringing';
create unique index job_offers_one_ringing_per_tech on public.job_offers (technician_id) where status = 'ringing';
create index job_offers_expiry_idx on public.job_offers (expires_at) where status = 'ringing';
create index job_offers_tech_idx on public.job_offers (technician_id, created_at desc);

-- ---------- reviews ----------
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references public.jobs (id) on delete cascade,
  customer_id uuid not null references public.profiles (id),
  technician_id uuid not null references public.technicians (id),
  rating smallint not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);
create index reviews_technician_idx on public.reviews (technician_id, created_at desc);

-- ---------- payments (Phase 3 stub; Stripe is the source of truth) ----------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id),
  stripe_payment_intent_id text unique,
  amount_cents int not null check (amount_cents >= 0),
  platform_fee_cents int not null default 0,
  currency text not null default 'cad',
  -- In-app card payments only. There is deliberately no cash option.
  method text not null default 'card' check (method = 'card'),
  status text not null default 'requires_payment',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger payments_updated_at before update on public.payments
  for each row execute function public.set_updated_at();

-- ---------- push devices ----------
create table public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform public.device_platform not null,
  token text not null unique,
  ring_capable boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index device_tokens_user_idx on public.device_tokens (user_id);

-- ---------- audit ----------
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
