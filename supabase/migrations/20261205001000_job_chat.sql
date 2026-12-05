-- Chat between the customer and their technician on a job. Admins can read it (support, disputes).
-- New messages fire pg_notify('eze_job_message') so the dispatch worker can push the other person.
create table public.job_messages (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.jobs (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index job_messages_job_idx on public.job_messages (job_id, id);

alter table public.job_messages enable row level security;

create policy job_messages_read_party_or_admin on public.job_messages for select to authenticated using (
  public.is_admin() or exists (
    select 1 from public.jobs j
    where j.id = job_messages.job_id and (j.customer_id = (select auth.uid()) or j.assigned_technician_id = (select auth.uid()))
  )
);

-- Sending: only the customer or the assigned technician, as themselves, while the technician is on the job.
create policy job_messages_send_party on public.job_messages for insert to authenticated with check (
  sender_id = (select auth.uid()) and exists (
    select 1 from public.jobs j
    where j.id = job_messages.job_id
      and (j.customer_id = (select auth.uid()) or j.assigned_technician_id = (select auth.uid()))
      and j.status in ('accepted', 'en_route', 'arrived', 'in_progress', 'pending_completion')
  )
);

create or replace function public.job_messages_notify() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_notify('eze_job_message', json_build_object('job_id', new.job_id, 'message_id', new.id, 'sender_id', new.sender_id)::text);
  return new;
end $$;
revoke execute on function public.job_messages_notify() from public, anon, authenticated;

create trigger job_messages_notify after insert on public.job_messages
  for each row execute function public.job_messages_notify();
