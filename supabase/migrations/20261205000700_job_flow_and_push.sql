-- Phase 2: job flow events for push notifications, remote jobs skip the drive, push tokens per app.

-- Remote support has no drive: the technician goes from accepted straight to working.
-- (The API only allows this for remote jobs.)
insert into public.job_transitions (from_status, to_status) values ('accepted', 'in_progress') on conflict do nothing;

-- Which app a push token belongs to, so a ring only goes to the technician app.
alter table public.device_tokens
  add column app text not null default 'customer' check (app in ('customer', 'technician'));

-- Tell the dispatch worker about every status change so it can push the right person.
create or replace function public.jobs_notify_event() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status then
    perform pg_notify('eze_job_event', json_build_object('job_id', new.id, 'from', old.status, 'to', new.status)::text);
  end if;
  return new;
end $$;
revoke execute on function public.jobs_notify_event() from public, anon, authenticated;
create trigger jobs_notify_event after update of status on public.jobs
  for each row execute function public.jobs_notify_event();
