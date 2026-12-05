-- Dispatch: job state machine, nearby search, 30-second offers with atomic accept, expiry sweep, reputation counters.

-- ---------- job state machine ----------
create table public.job_transitions (
  from_status public.job_status not null,
  to_status public.job_status not null,
  primary key (from_status, to_status)
);
insert into public.job_transitions (from_status, to_status) values
  ('draft', 'searching'), ('draft', 'cancelled'),
  ('searching', 'offered'), ('searching', 'expired'), ('searching', 'cancelled'),
  ('offered', 'accepted'), ('offered', 'searching'), ('offered', 'expired'), ('offered', 'cancelled'),
  ('accepted', 'en_route'), ('accepted', 'cancelled'),
  ('en_route', 'arrived'), ('en_route', 'cancelled'),
  ('arrived', 'in_progress'), ('arrived', 'cancelled'),
  ('in_progress', 'pending_completion'), ('in_progress', 'cancelled'),
  ('pending_completion', 'completed'), ('pending_completion', 'in_progress'),
  ('completed', 'paid'),
  ('paid', 'reviewed');

create or replace function public.jobs_guard_status() returns trigger
language plpgsql as $$
begin
  if new.status is distinct from old.status then
    if not exists (select 1 from public.job_transitions t where t.from_status = old.status and t.to_status = new.status) then
      raise exception 'invalid job status transition % -> %', old.status, new.status using errcode = 'check_violation';
    end if;
    if new.status = 'accepted' then new.accepted_at := now(); end if;
    if new.status = 'completed' then new.completed_at := now(); end if;
    if new.status = 'cancelled' then new.cancelled_at := now(); end if;
    insert into public.job_status_history (job_id, from_status, to_status, actor_id, note)
    values (new.id, old.status, new.status, coalesce(auth.uid(), nullif(current_setting('eze.actor_id', true), '')::uuid),
            nullif(current_setting('eze.status_note', true), ''));
  end if;
  return new;
end $$;
create trigger jobs_guard_status before update of status on public.jobs
  for each row execute function public.jobs_guard_status();

create or replace function public.jobs_initial_history() returns trigger
language plpgsql as $$
begin
  insert into public.job_status_history (job_id, from_status, to_status, actor_id)
  values (new.id, null, new.status, coalesce(auth.uid(), new.customer_id));
  return new;
end $$;
create trigger jobs_initial_history after insert on public.jobs
  for each row execute function public.jobs_initial_history();

-- ---------- nearby technicians ----------
-- Returns dispatchable techs for a job with the raw inputs for the match score (computed in @eze/shared).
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
    select j.id, j.location, j.delivery_mode, j.required_skill_ids, coalesce(array_length(j.required_skill_ids, 1), 0) as n_req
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
  where (
      -- remote support: any online tech who offers remote work, wherever they are
      (job.delivery_mode = 'remote' and t.offers_remote)
      or (job.delivery_mode = 'onsite' and t.offers_onsite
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

-- ---------- offers ----------
-- Ring one technician for a job. Fails (returns null) if the job isn't open or the tech is already ringing.
create or replace function public.create_job_offer(
  p_job_id uuid,
  p_technician_id uuid,
  p_ttl_seconds int default 30,
  p_score numeric default null,
  p_eta_minutes int default null,
  p_distance_m int default null,
  p_rank int default null
) returns public.job_offers
language plpgsql security definer set search_path = public as $$
declare
  v_offer public.job_offers;
begin
  update public.jobs set status = 'offered', offer_attempts = offer_attempts + 1
  where id = p_job_id and status = 'searching';
  if not found then
    return null;
  end if;

  begin
    insert into public.job_offers (job_id, technician_id, expires_at, score, eta_minutes, distance_m, rank)
    values (p_job_id, p_technician_id, now() + make_interval(secs => p_ttl_seconds), p_score, p_eta_minutes, p_distance_m, p_rank)
    returning * into v_offer;
  exception when unique_violation then
    -- tech is ringing elsewhere or was already offered this job: put the job back.
    update public.jobs set status = 'searching', offer_attempts = offer_attempts - 1 where id = p_job_id;
    return null;
  end;

  update public.technicians set offers_received = offers_received + 1, last_offer_at = now()
  where id = p_technician_id;
  return v_offer;
end $$;

-- Atomic accept: only the ringing tech, only before expiry. Returns true when this tech won the job.
create or replace function public.accept_job_offer(p_offer_id uuid, p_technician_id uuid default auth.uid())
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_offer public.job_offers;
begin
  if auth.uid() is not null and p_technician_id is distinct from auth.uid() then
    raise exception 'not your offer' using errcode = 'insufficient_privilege';
  end if;
  update public.job_offers
  set status = 'accepted', responded_at = now()
  where id = p_offer_id and technician_id = p_technician_id and status = 'ringing' and expires_at > now()
  returning * into v_offer;
  if not found then
    return false;
  end if;

  update public.jobs j
  set status = 'accepted',
      assigned_technician_id = v_offer.technician_id
  where j.id = v_offer.job_id and j.status = 'offered';
  if not found then
    raise exception 'job % is no longer open', v_offer.job_id;  -- rolls back the offer update too
  end if;

  update public.technicians set offers_accepted = offers_accepted + 1 where id = p_technician_id;
  return true;
end $$;

create or replace function public.decline_job_offer(p_offer_id uuid, p_technician_id uuid default auth.uid(), p_reason text default null)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_offer public.job_offers;
begin
  if auth.uid() is not null and p_technician_id is distinct from auth.uid() then
    raise exception 'not your offer' using errcode = 'insufficient_privilege';
  end if;
  update public.job_offers
  set status = 'declined', responded_at = now(), decline_reason = p_reason
  where id = p_offer_id and technician_id = p_technician_id and status = 'ringing'
  returning * into v_offer;
  if not found then
    return false;
  end if;
  update public.jobs set status = 'searching' where id = v_offer.job_id and status = 'offered';
  update public.technicians set offers_declined = offers_declined + 1 where id = p_technician_id;
  perform pg_notify('eze_dispatch', v_offer.job_id::text);
  return true;
end $$;

-- Expire stale rings and put their jobs back to searching. Returns the job ids that need another dispatch round.
create or replace function public.expire_job_offers()
returns setof uuid
language plpgsql security definer set search_path = public as $$
begin
  return query
  with expired as (
    update public.job_offers
    set status = 'expired', responded_at = now()
    where status = 'ringing' and expires_at <= now()
    returning job_id, technician_id
  ), techs as (
    update public.technicians t
    set offers_expired = offers_expired + 1
    from expired e where t.id = e.technician_id
    returning t.id
  ), reopened as (
    update public.jobs j set status = 'searching'
    from expired e where j.id = e.job_id and j.status = 'offered'
    returning j.id
  )
  select id from reopened;
end $$;

-- Cancelling a job withdraws any live ring.
create or replace function public.jobs_withdraw_offers() returns trigger
language plpgsql as $$
begin
  if new.status in ('cancelled', 'expired') and old.status is distinct from new.status then
    update public.job_offers set status = 'withdrawn', responded_at = now()
    where job_id = new.id and status = 'ringing';
  end if;
  if new.status = 'completed' and old.status is distinct from new.status and new.assigned_technician_id is not null then
    update public.technicians set jobs_completed = jobs_completed + 1 where id = new.assigned_technician_id;
  end if;
  return new;
end $$;
create trigger jobs_withdraw_offers after update of status on public.jobs
  for each row execute function public.jobs_withdraw_offers();

-- Wake the dispatch worker when a job starts searching.
create or replace function public.jobs_notify_dispatch() returns trigger
language plpgsql as $$
begin
  if new.status = 'searching' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    perform pg_notify('eze_dispatch', new.id::text);
  end if;
  return new;
end $$;
create trigger jobs_notify_dispatch after insert or update of status on public.jobs
  for each row execute function public.jobs_notify_dispatch();

-- ---------- technician presence ----------
create or replace function public.update_my_location(p_lat double precision, p_lng double precision)
returns void
language sql security definer set search_path = public, extensions as $$
  update public.technicians
  set last_location = st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography,
      last_location_at = now()
  where id = auth.uid();
$$;

create or replace function public.set_my_online(p_online boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.technicians set is_online = p_online
  where id = auth.uid() and (not p_online or status = 'approved');
  if p_online and not found then
    raise exception 'technician is not approved yet';
  end if;
end $$;

-- ---------- reviews -> rating ----------
create or replace function public.reviews_refresh_rating() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.technicians t
  set rating_avg = s.avg, rating_count = s.cnt
  from (select avg(rating)::numeric(3, 2) as avg, count(*)::int as cnt
        from public.reviews where technician_id = coalesce(new.technician_id, old.technician_id)) s
  where t.id = coalesce(new.technician_id, old.technician_id);
  return null;
end $$;
create trigger reviews_refresh_rating after insert or update or delete on public.reviews
  for each row execute function public.reviews_refresh_rating();
