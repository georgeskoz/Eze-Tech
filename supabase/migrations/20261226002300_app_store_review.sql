-- What Apple and Google ask for before the apps go in their stores:
--  * Block: a customer or technician can block the other person from the job chat. They are never matched again.
--  * Demo accounts: the store reviewers' customer and technician only ever meet each other, never real people.
--  * The terms and privacy links point at pages the API serves itself (the old eze-tech.net addresses don't work).
-- Run this BEFORE the server version that uses it. Safe to run twice.
--
-- Rollback: re-create find_candidate_technicians from 20261205000200_dispatch.sql, then
--   drop table public.user_blocks; alter table public.profiles drop column is_demo;
--   (the old legal_documents rows are still there with is_current = false)

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);
-- Only the API reads and writes these.
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from anon, authenticated;

-- Set by hand for the reviewers' two accounts. People can't change it themselves (see the column grants in 000300_rls).
alter table public.profiles add column if not exists is_demo boolean not null default false;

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
    select j.id, j.customer_id, j.location, j.delivery_mode, j.required_skill_ids, coalesce(array_length(j.required_skill_ids, 1), 0) as n_req
    from public.jobs j where j.id = p_job_id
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
  join public.profiles c on c.id = job.customer_id
  where (
      -- remote support: any online tech who offers remote work, wherever they are
      (job.delivery_mode = 'remote' and t.offers_remote)
      or (job.delivery_mode = 'onsite' and t.offers_onsite
          and t.last_location is not null
          and t.last_location_at > now() - p_location_max_age
          and st_dwithin(t.last_location, job.location, least(p_radius_km, t.service_radius_km) * 1000))
    )
    -- demo accounts (App Store and Google Play reviewers) only ever meet each other
    and p.is_demo = c.is_demo
    -- neither of the two has blocked the other
    and not exists (select 1 from public.user_blocks b
                    where (b.blocker_id = c.id and b.blocked_id = t.id) or (b.blocker_id = t.id and b.blocked_id = c.id))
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

-- ---------- terms and privacy ----------
-- A new version, so everyone is asked to accept it once.
update public.legal_documents set is_current = false where version <> '2026-12' and is_current;
insert into public.legal_documents (kind, language, version, title, url, is_current) values
  ('terms_customer', 'en', '2026-12', 'Terms of Service for Customers', 'https://eze-api.onrender.com/pages/terms-customers', true),
  ('terms_customer', 'fr', '2026-12', 'Conditions d''utilisation pour les clients', 'https://eze-api.onrender.com/pages/terms-customers?lang=fr', true),
  ('terms_technician', 'en', '2026-12', 'Technician Services Agreement', 'https://eze-api.onrender.com/pages/terms-technicians', true),
  ('terms_technician', 'fr', '2026-12', 'Entente de services du technicien', 'https://eze-api.onrender.com/pages/terms-technicians?lang=fr', true),
  ('privacy', 'en', '2026-12', 'Privacy Policy', 'https://eze-api.onrender.com/pages/privacy', true),
  ('privacy', 'fr', '2026-12', 'Politique de confidentialité', 'https://eze-api.onrender.com/pages/privacy?lang=fr', true)
on conflict (kind, language, version) do update set title = excluded.title, url = excluded.url, is_current = true;
