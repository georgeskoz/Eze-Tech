-- Send a package (Georges, Dec 2026): a courier picks a package up at one address and takes it to another.
--
-- A package is a job (jobs.kind = 'package'), so the card hold, the 30-second ring, chat, invoices, payouts, problem
-- reports and ratings work the same way as for repairs. Everything only a package needs is in package_deliveries.
-- How the job statuses read for a package:
--   accepted -> en_route (driving to the pickup) -> arrived (at the pickup) -> in_progress (package on board)
--   -> completed (delivered, or brought back to the pickup address after a failed delivery).
-- Couriers are approved technicians who asked to deliver packages and were approved for it by an admin.
--
-- Load this BEFORE the server that goes with it is deployed. It only adds things; the current apps keep working.
-- Rollback:
--   delete the package jobs, then: drop table public.package_messages, public.package_photos, public.package_deliveries, public.package_rates;
--   drop trigger profiles_erase_package_contacts on public.profiles; drop function public.profiles_erase_package_contacts(), public.purge_package_contacts(),
--     public.erase_package_contacts(uuid[]), public.can_see_package_photo(text), public.package_rate(uuid);
--   alter table public.jobs drop column kind, drop column tip_cents; alter table public.invoices drop column tip_cents;
--   alter table public.payments drop column tip_cents, drop column return_hold_cents;
--   alter table public.technicians drop column offers_delivery, drop column delivery_requested_at, drop column delivery_approved_at, drop column delivery_note;
--   delete from public.job_transitions where from_status = 'in_progress' and to_status = 'completed';
--   delete from public.platform_settings where key like 'package_%';
--   then re-create find_candidate_technicians, issue_invoice and the dispute reasons from the earlier migrations.

-- ---------- jobs ----------
alter table public.jobs
  add column if not exists kind text not null default 'service' check (kind in ('service', 'package')),
  -- The tip goes to the courier in full: no platform share.
  add column if not exists tip_cents int not null default 0 check (tip_cents between 0 and 20000);
create index if not exists jobs_packages_idx on public.jobs (updated_at desc) where kind = 'package';

-- A package is done when the courier proves the delivery; the sender isn't asked to confirm. (Repairs still go through
-- pending_completion: the server only uses this step for packages.)
insert into public.job_transitions (from_status, to_status) values ('in_progress', 'completed') on conflict do nothing;

-- ---------- couriers ----------
alter table public.technicians
  add column if not exists offers_delivery boolean not null default false,   -- the courier's own on/off choice
  add column if not exists delivery_requested_at timestamptz,                -- asked, and agreed to the courier rules
  add column if not exists delivery_approved_at timestamptz,                 -- an admin checked licence, insurance, vehicle
  add column if not exists delivery_note text check (char_length(delivery_note) <= 500);

-- ---------- prices ----------
-- One row per market, in the market's currency. A city without a row uses its country's row; with neither (or inactive),
-- packages aren't offered there. TODO(georges): every amount below is a starting point.
create table if not exists public.package_rates (
  market_id uuid primary key references public.markets (id) on delete cascade,
  is_active boolean not null default true,
  base_cents int not null check (base_cents >= 0),
  included_km numeric(5, 1) not null default 3 check (included_km >= 0),
  per_km_cents int not null check (per_km_cents >= 0),
  medium_cents int not null default 300 check (medium_cents >= 0),
  large_cents int not null default 700 check (large_cents >= 0),
  express_cents int not null default 400 check (express_cents >= 0),
  -- Price of the trip back when a delivery fails, as a share of the delivery price.
  return_percent int not null default 50 check (return_percent between 0 and 100),
  max_km numeric(5, 1) not null default 40 check (max_km > 0 and max_km <= 200),
  max_value_cents int not null default 10000 check (max_value_cents > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.package_rates (market_id, base_cents, per_km_cents)
select id, 899, 110 from public.markets where kind = 'country' and country_code = 'CA'
on conflict do nothing;

create or replace function public.package_rate(p_market_id uuid) returns public.package_rates
language sql stable security definer set search_path = public as $$
  select r.* from public.markets target
  join public.package_rates r on true
  join public.markets m on m.id = r.market_id
  where target.id = p_market_id
    and (r.market_id = target.id or (m.kind = 'country' and m.country_code = target.country_code))
  order by (r.market_id = target.id) desc
  limit 1;
$$;

insert into public.platform_settings (key, value) values
  ('packages_enabled', 'true'::jsonb),
  -- How long a courier waits at the door before a delivery can be marked "nobody there".
  ('package_wait_minutes', '5'::jsonb),
  ('package_standard_hours', '3'::jsonb)
on conflict (key) do nothing;

-- ---------- the package ----------
create table if not exists public.package_deliveries (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  -- sending: the customer hands it over. receiving: the customer is waiting for it.
  direction text not null check (direction in ('sending', 'receiving')),

  pickup_name text not null check (char_length(pickup_name) between 1 and 120),
  pickup_phone text not null check (char_length(pickup_phone) between 7 and 20),
  pickup_address text not null check (char_length(pickup_address) between 3 and 300),
  pickup_unit text check (char_length(pickup_unit) <= 60),
  pickup_location extensions.geography(point, 4326) not null,
  pickup_place text not null default 'house' check (pickup_place in ('house', 'apartment', 'office', 'hotel', 'other')),
  pickup_method text not null default 'curb' check (pickup_method in ('curb', 'door')),
  pickup_instructions text check (char_length(pickup_instructions) <= 500),

  dropoff_name text not null check (char_length(dropoff_name) between 1 and 120),
  dropoff_phone text not null check (char_length(dropoff_phone) between 7 and 20),
  dropoff_address text not null check (char_length(dropoff_address) between 3 and 300),
  dropoff_unit text check (char_length(dropoff_unit) <= 60),
  dropoff_location extensions.geography(point, 4326) not null,
  dropoff_place text not null default 'house' check (dropoff_place in ('house', 'apartment', 'office', 'hotel', 'other')),
  -- curb = meet the courier outside, door = hand it over at the door, leave = leave it at the door with a photo.
  dropoff_method text not null default 'curb' check (dropoff_method in ('curb', 'door', 'leave')),
  dropoff_instructions text check (char_length(dropoff_instructions) <= 500),

  size text not null check (size in ('envelope', 'small', 'medium', 'large')),
  weight_kg numeric(4, 1) not null check (weight_kg > 0 and weight_kg <= 23),
  category text not null check (category in ('documents', 'clothing', 'electronics', 'household', 'food', 'gift', 'other')),
  contents text not null check (char_length(contents) between 3 and 200),
  declared_value_cents int not null check (declared_value_cents >= 0),
  sealed_confirmed_at timestamptz not null,
  -- The rules the customer agreed to when ordering this package.
  terms_version text not null,
  terms_accepted_at timestamptz not null,

  speed text not null check (speed in ('express', 'standard')),
  distance_km numeric(5, 1) not null,
  deliver_by timestamptz not null,
  price_lines jsonb not null,                 -- [{code, amount_cents}] as shown to the customer
  delivery_cents int not null check (delivery_cents >= 0),
  return_fee_cents int not null check (return_fee_cents >= 0),

  -- Handoff code when the customer asked for one (only when someone is there to say it). The courier never gets it from us: the receiver reads it out.
  pin text check (pin ~ '^[0-9]{4}$'),
  pin_attempts int not null default 0,
  -- Secret in the live tracking link for the other person (no account needed).
  tracking_token text not null unique check (char_length(tracking_token) >= 32),

  picked_up_at timestamptz,
  at_dropoff_at timestamptz,
  failed_at timestamptz,
  fail_reason text check (fail_reason in ('nobody_there', 'refused', 'wrong_address', 'no_access', 'unsafe', 'other')),
  fail_note text check (char_length(fail_note) <= 500),
  finished_at timestamptz,
  outcome text check (outcome in ('delivered', 'returned')),
  received_by text check (char_length(received_by) <= 120),
  pin_confirmed boolean not null default false,
  -- How far the courier's phone was from the address when they finished (for support).
  finish_distance_m int,
  closed_by_admin uuid references public.profiles (id),
  contacts_erased_at timestamptz,
  created_at timestamptz not null default now(),
  constraint package_no_pin_when_left check (dropoff_method <> 'leave' or pin is null),
  constraint package_outcome_when_finished check ((finished_at is null) = (outcome is null))
);

create table if not exists public.package_photos (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  kind text not null check (kind in ('package', 'pickup', 'dropoff', 'problem', 'return')),
  storage_path text not null unique,          -- <uploader id>/<file> in the private 'package-photos' bucket
  uploaded_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint package_photos_own_folder check (split_part(storage_path, '/', 1) = uploaded_by::text)
);
create index if not exists package_photos_job_idx on public.package_photos (job_id, created_at);

-- Text messages to the person at the other end, one of each kind per package (also stops two workers sending twice).
create table if not exists public.package_messages (
  job_id uuid not null references public.jobs (id) on delete cascade,
  kind text not null,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  created_at timestamptz not null default now(),
  primary key (job_id, kind)
);

-- ---------- who can read what ----------
-- Names, phones, addresses and the PIN only leave through the server, which gives each person what they need.
alter table public.package_deliveries enable row level security;
alter table public.package_photos enable row level security;
alter table public.package_messages enable row level security;
revoke all on public.package_deliveries, public.package_photos, public.package_messages from anon, authenticated;

alter table public.package_rates enable row level security;
drop policy if exists package_rates_read on public.package_rates;
create policy package_rates_read on public.package_rates for select to authenticated using (true);
drop policy if exists package_rates_admin_write on public.package_rates;
create policy package_rates_admin_write on public.package_rates for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Photos: whoever uploaded it, the customer and the courier of that package, and admins.
create or replace function public.can_see_package_photo(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select split_part(p_path, '/', 1) = auth.uid()::text or public.is_admin() or exists (
    select 1 from public.package_photos f join public.jobs j on j.id = f.job_id
    where f.storage_path = p_path and (j.customer_id = auth.uid() or j.assigned_technician_id = auth.uid()));
$$;
revoke execute on function public.can_see_package_photo(text) from public, anon;
grant execute on function public.can_see_package_photo(text) to authenticated;
revoke execute on function public.package_rate(uuid) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'storage' and c.relname = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('package-photos', 'package-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/heic', 'image/webp'])
    on conflict (id) do nothing;
    execute 'drop policy if exists package_photos_upload_own on storage.objects';
    execute $p$create policy package_photos_upload_own on storage.objects for insert to authenticated
      with check (bucket_id = 'package-photos' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute 'drop policy if exists package_photos_read on storage.objects';
    execute $p$create policy package_photos_read on storage.objects for select to authenticated
      using (bucket_id = 'package-photos' and public.can_see_package_photo(name))$p$;
    -- No delete policy: these photos are proof of pickup and delivery.
  end if;
end $$;

-- ---------- which couriers can take it ----------
-- Same as before for repairs. For a package: approved couriers near the PICKUP whose vehicle fits. Medium, large or
-- heavy packages need a car; on foot, by bicycle or by transit only short trips.
create or replace function public.find_candidate_technicians(
  p_job_id uuid,
  p_radius_km numeric default 25,
  p_limit int default 10,
  p_location_max_age interval default interval '5 minutes'
) returns table (
  technician_id uuid,
  full_name text,
  distance_m double precision,
  skill_fit double precision,
  rating_avg numeric,
  rating_count int,
  acceptance_rate double precision,
  completion_rate double precision,
  minutes_since_last_offer double precision
)
language sql stable security definer set search_path = public, extensions as $$
  with job as (
    select j.id, j.kind, j.customer_id, j.location, j.delivery_mode, j.required_skill_ids, coalesce(array_length(j.required_skill_ids, 1), 0) as n_req,
           pd.size, pd.weight_kg, pd.distance_km
    from public.jobs j left join public.package_deliveries pd on pd.job_id = j.id
    where j.id = p_job_id
  )
  select
    t.id,
    p.full_name,
    case when job.delivery_mode = 'remote' then null else st_distance(t.last_location, job.location) end as distance_m,
    case when job.n_req = 0 then 1.0
         else coalesce((select sum(ts.proficiency) / 3.0 from public.technician_skills ts
                        where ts.technician_id = t.id and ts.skill_id = any (job.required_skill_ids)), 0) / job.n_req
    end as skill_fit,
    t.rating_avg,
    t.rating_count,
    case when t.offers_received = 0 then null else t.offers_accepted::float / t.offers_received end,
    case when t.offers_accepted = 0 then null else t.jobs_completed::float / t.offers_accepted end,
    case when t.last_offer_at is null then null else extract(epoch from now() - t.last_offer_at) / 60 end
  from job
  join public.technicians t on t.status = 'approved' and t.is_online
  join public.profiles p on p.id = t.id and not p.is_blocked
  where (
      -- remote support: any online tech who offers remote work, wherever they are
      (job.kind = 'service' and job.delivery_mode = 'remote' and t.offers_remote)
      or (job.delivery_mode = 'onsite'
          and case when job.kind = 'package'
                then t.offers_delivery and t.delivery_approved_at is not null
                     and (t.transport_mode = 'car'
                          or (job.size in ('envelope', 'small') and job.weight_kg <= 5
                              and (t.transport_mode = 'motorcycle' or (t.transport_mode in ('bicycle', 'transit', 'walk') and job.distance_km <= 8))))
                else t.offers_onsite end
          and t.last_location is not null
          and t.last_location_at > now() - p_location_max_age
          and st_dwithin(t.last_location, job.location, least(p_radius_km, t.service_radius_km) * 1000))
    )
    -- not already offered this job
    and not exists (select 1 from public.job_offers o where o.job_id = job.id and o.technician_id = t.id)
    -- not ringing for another job
    and not exists (select 1 from public.job_offers o where o.technician_id = t.id and o.status = 'ringing')
    -- not busy on an active job
    and not exists (select 1 from public.jobs a where a.assigned_technician_id = t.id
                    and a.status in ('accepted', 'en_route', 'arrived', 'in_progress'))
  order by case when job.delivery_mode = 'remote' then null else t.last_location <-> job.location end nulls last,
           t.rating_avg desc nulls last
  limit p_limit;
$$;
revoke execute on function public.find_candidate_technicians(uuid, numeric, int, interval) from public, anon, authenticated;

-- ---------- money ----------
alter table public.payments
  add column if not exists tip_cents int not null default 0 check (tip_cents >= 0),
  -- Part of the hold kept aside for a possible trip back. Never charged when the package is delivered.
  add column if not exists return_hold_cents int not null default 0 check (return_hold_cents >= 0);
alter table public.invoices add column if not exists tip_cents int not null default 0 check (tip_cents >= 0);

-- Same as before for repairs. Packages: one line for the delivery, one for the trip back if there was one, and the tip
-- after tax (no sales tax on a voluntary tip; TODO(accountant): confirm). The courier's payout is their share + the whole tip.
create or replace function public.issue_invoice(p_job_id uuid) returns public.invoices
language plpgsql security definer set search_path = public as $$
declare
  v_inv public.invoices;
  v_job public.jobs;
  v_pkg public.package_deliveries;
  v_customer public.profiles;
  v_org public.organizations;
  v_share numeric := coalesce(public.setting_text('technician_share_percent')::numeric, 70);
  v_lines jsonb;
  v_taxes jsonb;
  v_tax_total int;
  v_payout int;
begin
  select * into v_inv from public.invoices where job_id = p_job_id;
  if found then return v_inv; end if;

  select * into v_job from public.jobs where id = p_job_id;
  if v_job.price_cents is null then
    raise exception 'job % has no price', p_job_id;
  end if;
  select * into v_customer from public.profiles where id = v_job.customer_id;
  if v_job.organization_id is not null then
    select * into v_org from public.organizations where id = v_job.organization_id;
  end if;

  if v_job.kind = 'package' then
    select * into v_pkg from public.package_deliveries where job_id = p_job_id;
    v_lines := jsonb_build_array(jsonb_build_object(
      'description', 'Package delivery (' || v_pkg.speed || ', ' || v_pkg.distance_km || ' km)',
      'quantity', 1, 'unit_price_cents', v_pkg.delivery_cents, 'amount_cents', v_pkg.delivery_cents));
    if v_job.price_cents > v_pkg.delivery_cents then
      v_lines := v_lines || jsonb_build_object(
        'description', 'Return trip', 'quantity', 1,
        'unit_price_cents', v_job.price_cents - v_pkg.delivery_cents, 'amount_cents', v_job.price_cents - v_pkg.delivery_cents);
    end if;
  else
    v_lines := jsonb_build_array(jsonb_build_object(
      'description', v_job.title || case when v_job.delivery_mode = 'remote' then ' (remote support)' else ' (on site)' end,
      'quantity', 1, 'unit_price_cents', v_job.price_cents, 'amount_cents', v_job.price_cents));
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'rate', t.rate, 'amount_cents', t.amount_cents,
                    'registration_number', public.setting_text(t.registration_setting))), '[]'::jsonb),
         coalesce(sum(t.amount_cents), 0)::int
    into v_taxes, v_tax_total
  from public.compute_taxes(v_job.tax_country_code, v_job.tax_region_code, v_job.price_cents,
                            coalesce(v_job.completed_at, now())::date) t;

  v_payout := round(v_job.price_cents * v_share / 100.0)::int;

  insert into public.invoices (number, job_id, customer_id, organization_id, technician_id, currency, seller, bill_to, lines,
                               subtotal_cents, tax_lines, tax_total_cents, tip_cents, total_cents, technician_payout_cents, platform_fee_cents)
  values (
    'EZ-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.invoice_number_seq')::text, 6, '0'),
    v_job.id, v_job.customer_id, v_job.organization_id, v_job.assigned_technician_id, v_job.currency,
    jsonb_build_object('name', coalesce(public.setting_text('company_legal_name'), 'Eze-Tech'),
                       'address', public.setting_text('company_address'),
                       'email', public.setting_text('company_billing_email')),
    jsonb_strip_nulls(jsonb_build_object(
      'name', coalesce(v_org.legal_name, v_customer.full_name),
      'contact', case when v_org.id is not null then v_customer.full_name end,
      'email', coalesce(v_org.billing_email, v_customer.email),
      'phone', coalesce(v_org.phone, v_customer.phone),
      -- a package's pickup address may be someone else's: only print it for repairs
      'address', coalesce(v_org.address_text, case when v_job.kind = 'service' then v_job.address_text end),
      'gst_number', v_org.gst_number,
      'qst_number', v_org.qst_number)),
    v_lines,
    v_job.price_cents, v_taxes, v_tax_total, v_job.tip_cents, v_job.price_cents + v_tax_total + v_job.tip_cents,
    v_payout + v_job.tip_cents, v_job.price_cents - v_payout)
  returning * into v_inv;
  return v_inv;
end $$;
revoke execute on function public.issue_invoice(uuid) from public, anon, authenticated;

-- ---------- problems ----------
alter table public.job_disputes drop constraint if exists job_disputes_reason_check;
alter table public.job_disputes add constraint job_disputes_reason_check
  check (reason in ('not_fixed', 'damage', 'overcharged', 'no_show', 'behaviour', 'other', 'not_received', 'late', 'prohibited_item'));

-- ---------- privacy ----------
-- The people at each end didn't sign up with us, so their names, phones and door notes are erased 90 days after the
-- package is finished (and right away when the customer deletes their account). The addresses' streets stay for the records.
create or replace function public.erase_package_contacts(p_jobs uuid[]) returns void
language sql security definer set search_path = public as $$
  update public.package_deliveries
     set pickup_name = '-', pickup_phone = '0000000', pickup_unit = null, pickup_instructions = null,
         dropoff_name = '-', dropoff_phone = '0000000', dropoff_unit = null, dropoff_instructions = null,
         received_by = null, contacts_erased_at = now()
   where job_id = any (p_jobs) and contacts_erased_at is null;
$$;
create or replace function public.purge_package_contacts() returns void
language sql security definer set search_path = public as $$
  select public.erase_package_contacts(array(
    select j.id from public.jobs j join public.package_deliveries d on d.job_id = j.id
    where d.contacts_erased_at is null and j.updated_at < now() - interval '90 days'
      and j.status in ('completed', 'paid', 'reviewed', 'cancelled', 'expired', 'draft')
      and not exists (select 1 from public.job_disputes x where x.job_id = j.id and x.status = 'open')));
$$;
revoke execute on function public.erase_package_contacts(uuid[]) from public, anon, authenticated;
revoke execute on function public.purge_package_contacts() from public, anon, authenticated;

create or replace function public.profiles_erase_package_contacts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.erase_package_contacts(array(select id from public.jobs where customer_id = new.id and kind = 'package'));
  return new;
end $$;
revoke execute on function public.profiles_erase_package_contacts() from public, anon, authenticated;
drop trigger if exists profiles_erase_package_contacts on public.profiles;
create trigger profiles_erase_package_contacts after update of deleted_at on public.profiles
  for each row when (new.deleted_at is not null and old.deleted_at is null)
  execute function public.profiles_erase_package_contacts();

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('eze-purge-package-contacts', '20 8 * * *', 'select public.purge_package_contacts()');
  end if;
end $$;
