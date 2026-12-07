-- Technician sign-up, closer to the old Eze Tech provider app (Dec 2026, Georges):
--  * profile photo taken as a selfie (customers see it; the team compares it with the ID). Required for approval.
--  * which government ID was uploaded (passport, PR card, green card...), front/back, plus an optional driver's licence.
--  * home address (country -> province/state -> city -> street -> postal/ZIP), kept private.
--  * tax registration: GST/HST number (Canada) and QST number (Quebec). Optional: small suppliers under $30,000 don't need one.
--  * "I am 18 or older" confirmation.
--
-- Rollback:
--   alter table public.technicians drop column home_country_code, drop column home_region_code, drop column home_city,
--     drop column home_street, drop column home_postal_code, drop column tax_registered, drop column gst_hst_number,
--     drop column qst_number, drop column business_name, drop column adult_confirmed_at;
--   alter table public.technician_documents drop column id_type, drop column side;
--   (then restore the kind check from 20261206001400_resume_document.sql)
--   update public.platform_settings set value = '["government_id","police_check"]' where key = 'technician_required_documents';
--   delete from storage.buckets where id = 'avatars';  -- only once the bucket is empty

alter table public.technicians
  add column if not exists home_country_code text check (home_country_code in ('CA', 'US')),
  add column if not exists home_region_code text check (char_length(home_region_code) between 2 and 3),
  add column if not exists home_city text check (char_length(home_city) <= 120),
  add column if not exists home_street text check (char_length(home_street) <= 200),
  add column if not exists home_postal_code text check (char_length(home_postal_code) <= 12),
  add column if not exists tax_registered boolean not null default false,
  add column if not exists gst_hst_number text check (gst_hst_number ~ '^[0-9]{9}RT[0-9]{4}$'),
  add column if not exists qst_number text check (qst_number ~ '^[0-9]{10}TQ[0-9]{4}$'),
  add column if not exists business_name text check (char_length(business_name) <= 160),
  add column if not exists adult_confirmed_at timestamptz;

alter table public.technician_documents drop constraint if exists technician_documents_kind_check;
alter table public.technician_documents add constraint technician_documents_kind_check
  check (kind in ('government_id', 'certification', 'insurance', 'police_check', 'resume', 'drivers_licence', 'other'));
alter table public.technician_documents
  add column if not exists id_type text check (id_type in ('passport', 'citizenship_card', 'pr_card', 'work_permit', 'green_card', 'us_passport', 'ead_card', 'other')),
  add column if not exists side text check (side in ('front', 'back'));

-- The selfie (profile photo) is now required before approval.
insert into public.platform_settings (key, value) values ('technician_required_documents', '["government_id","police_check","selfie"]'::jsonb)
on conflict (key) do update set value = case
  when public.platform_settings.value ? 'selfie' then public.platform_settings.value
  else public.platform_settings.value || '["selfie"]'::jsonb end;

-- Profile photos: anyone can view (customers see their technician), each person uploads only into their own folder.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') and exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'storage' and c.relname = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/heic', 'image/webp'])
    on conflict (id) do nothing;
    execute 'drop policy if exists avatars_upload_own on storage.objects';
    execute $p$create policy avatars_upload_own on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute 'drop policy if exists avatars_delete_own on storage.objects';
    execute $p$create policy avatars_delete_own on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  end if;
end $$;
