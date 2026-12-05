-- Disputes ("report a problem" after a job) and account self-service (delete my account).

-- ---------- disputes ----------
-- The customer or the technician reports a problem on a finished or cancelled job; an admin decides.
-- A refund decision is recorded here (refund_cents, refund_status 'pending'); the card refund itself runs once
-- Stripe payments are connected (Phase 3).
create table public.job_disputes (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  opened_by uuid not null references public.profiles (id),
  opener_role text not null check (opener_role in ('customer', 'technician')),
  reason text not null check (reason in ('not_fixed', 'damage', 'overcharged', 'no_show', 'behaviour', 'other')),
  details text not null check (char_length(btrim(details)) between 10 and 2000),
  status text not null default 'open' check (status in ('open', 'resolved')),
  outcome text check (outcome in ('refund_full', 'refund_partial', 'no_refund', 'other')),
  refund_cents int check (refund_cents >= 0),
  refund_status text not null default 'none' check (refund_status in ('none', 'pending', 'done')),
  resolution_note text,
  resolved_by uuid references public.profiles (id),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint job_disputes_resolved_has_outcome check (status = 'open' or outcome is not null)
);
-- One open dispute per job at a time.
create unique index job_disputes_one_open on public.job_disputes (job_id) where status = 'open';
create index job_disputes_status_idx on public.job_disputes (status, created_at);

alter table public.job_disputes enable row level security;
create policy job_disputes_read_party_or_admin on public.job_disputes for select to authenticated using (
  public.is_admin() or exists (
    select 1 from public.jobs j
    where j.id = job_disputes.job_id and (j.customer_id = (select auth.uid()) or j.assigned_technician_id = (select auth.uid()))
  )
);
-- Opening and resolving go through the API (checks the job state and the 14-day window).
revoke insert, update, delete on public.job_disputes from anon, authenticated;

-- ---------- account deletion ----------
alter table public.profiles add column if not exists deleted_at timestamptz;

-- Deletes what we don't need to keep and anonymizes the rest. Jobs, invoices, reviews and payments stay (tax law and
-- the other person's records) but no longer show a name, email or phone. Returns the technician document file paths
-- so the API can remove the files from storage. Refuses while a job is underway. Server-only.
create or replace function public.delete_account(p_user uuid) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_paths text[];
begin
  if exists (
    select 1 from public.jobs j
    where (j.customer_id = p_user or j.assigned_technician_id = p_user)
      and j.status in ('searching', 'offered', 'accepted', 'en_route', 'arrived', 'in_progress', 'pending_completion')
  ) then
    raise exception 'ACTIVE_JOB' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(storage_path), '{}') into v_paths from public.technician_documents where technician_id = p_user;
  delete from public.technician_documents where technician_id = p_user;
  delete from public.customer_addresses where customer_id = p_user;
  delete from public.device_tokens where user_id = p_user;
  delete from public.organization_members where profile_id = p_user;
  delete from public.ai_requests where user_id = p_user;
  update public.technicians
     set status = 'suspended', is_online = false, last_location = null, last_location_at = null,
         bio = null, review_note = 'Account deleted by the user'
   where id = p_user;
  update public.profiles
     set full_name = null, phone = null, email = null, avatar_url = null, is_blocked = true, deleted_at = now()
   where id = p_user;
  insert into public.audit_log (actor_id, action, entity, entity_id) values (p_user, 'delete_account', 'profile', p_user::text);
  return v_paths;
end $$;
revoke execute on function public.delete_account(uuid) from public, anon, authenticated;
