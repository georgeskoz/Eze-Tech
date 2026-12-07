-- A technician who accepted a job can hand it back (can't fix it, wrong skills, can't get there...).
-- The job goes back to searching with the same card hold, and the next technician gets it.
-- After accepting, the technician has a review window (platform setting, default 10 minutes) to read the job and
-- message the customer. Handing back inside the window doesn't count against them; after it, it counts as a cancel.
--
-- Rollback:
--   delete from public.job_transitions where to_status = 'searching' and from_status in ('accepted', 'en_route', 'arrived');
--   drop table public.job_handbacks;
--   alter table public.jobs drop column handback_count;
--   delete from public.platform_settings where key = 'technician_review_minutes';

insert into public.job_transitions (from_status, to_status) values
  ('accepted', 'searching'), ('en_route', 'searching'), ('arrived', 'searching')
on conflict do nothing;

alter table public.jobs add column if not exists handback_count int not null default 0;

create table if not exists public.job_handbacks (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.jobs (id) on delete cascade,
  technician_id uuid not null references public.technicians (id),
  from_status public.job_status not null,
  reason text not null check (reason in ('cant_fix', 'not_my_skills', 'cant_get_there', 'customer_unreachable', 'other')),
  note text check (char_length(note) <= 500),
  within_review boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists job_handbacks_job_idx on public.job_handbacks (job_id);
create index if not exists job_handbacks_tech_idx on public.job_handbacks (technician_id, created_at desc);
alter table public.job_handbacks enable row level security;
-- Written by the server only; admins can read them in the portal.
drop policy if exists job_handbacks_admin_read on public.job_handbacks;
create policy job_handbacks_admin_read on public.job_handbacks for select to authenticated using (public.is_admin());

insert into public.platform_settings (key, value) values ('technician_review_minutes', '10'::jsonb)
on conflict (key) do nothing;
