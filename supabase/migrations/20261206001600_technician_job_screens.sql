-- Technician app screens from the old Eze Tech service-provider app:
--   * how the technician gets around (old sign-up "mode of transport"), shown to admins and used to judge ETAs
--   * the finishing report (Repaired / Can't be repaired / Upgraded / Parts needed / Other) the customer also sees
--   * the technician's rating of the customer (old "rating" screen), seen by admins only
--   * support email/phone for the "Contact us" screen (set by the admin; Georges: use contact@ezetech.tech for everything for now, no phone)
-- Rollback:
--   drop table public.customer_ratings;
--   alter table public.jobs drop column completion_outcome, drop column completion_notes;
--   alter table public.technicians drop column transport_mode, drop column vehicle_text;
--   delete from public.platform_settings where key in ('support_email', 'support_phone');

alter table public.technicians
  add column if not exists transport_mode text check (transport_mode in ('car', 'motorcycle', 'bicycle', 'transit', 'walk')),
  add column if not exists vehicle_text text check (char_length(vehicle_text) <= 120);

alter table public.jobs
  add column if not exists completion_outcome text check (completion_outcome in ('repaired', 'not_repairable', 'upgraded', 'parts_needed', 'other')),
  add column if not exists completion_notes text check (char_length(completion_notes) <= 1000);

create table if not exists public.customer_ratings (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  technician_id uuid not null references public.technicians (id),
  customer_id uuid not null references public.profiles (id),
  rating smallint not null check (rating between 1 and 5),
  comment text check (char_length(comment) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists customer_ratings_customer_idx on public.customer_ratings (customer_id, created_at desc);
alter table public.customer_ratings enable row level security;
-- Written by the server only; admins can read them in the portal.
drop policy if exists customer_ratings_admin_read on public.customer_ratings;
create policy customer_ratings_admin_read on public.customer_ratings for select to authenticated using (public.is_admin());

insert into public.platform_settings (key, value) values ('support_email', '"contact@ezetech.tech"'::jsonb), ('support_phone', '""'::jsonb)
on conflict (key) do nothing;
