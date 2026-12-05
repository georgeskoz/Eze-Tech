-- Technician onboarding: profile, skills and documents (ID, certificates, insurance, police check) reviewed by an
-- admin before the technician can go online. Bank details are never stored here (Stripe holds them, Phase 3).

alter table public.technicians
  add column submitted_at timestamptz,            -- the technician asked for review
  add column review_note text,                    -- why an admin rejected or suspended them (shown to the tech)
  add column reviewed_at timestamptz,
  add column reviewed_by uuid references public.profiles (id);

create table public.technician_documents (
  id uuid primary key default gen_random_uuid(),
  technician_id uuid not null references public.technicians (id) on delete cascade,
  kind text not null check (kind in ('government_id', 'certification', 'insurance', 'police_check', 'other')),
  -- object path in the private 'technician-documents' storage bucket: <technician id>/<file>
  storage_path text not null unique,
  file_name text,
  status text not null default 'submitted' check (status in ('submitted', 'accepted', 'rejected')),
  reviewer_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id),
  constraint technician_documents_own_folder check (split_part(storage_path, '/', 1) = technician_id::text)
);
create index technician_documents_tech_idx on public.technician_documents (technician_id, created_at desc);

alter table public.technician_documents enable row level security;
create policy technician_documents_read on public.technician_documents for select to authenticated
  using (technician_id = auth.uid() or public.is_admin());
-- Writes go through the API (service role), which checks the file is in the technician's own folder.

-- Private file storage (Supabase only; skipped on plain Postgres). Technicians upload into their own folder;
-- only they and admins can read the files. Files are never public.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') and exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'storage' and c.relname = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('technician-documents', 'technician-documents', false, 10485760,
            array['image/jpeg', 'image/png', 'image/heic', 'image/webp', 'application/pdf'])
    on conflict (id) do nothing;

    execute $p$create policy tech_docs_upload_own on storage.objects for insert to authenticated
      with check (bucket_id = 'technician-documents' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy tech_docs_read_own_or_admin on storage.objects for select to authenticated
      using (bucket_id = 'technician-documents' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()))$p$;
    execute $p$create policy tech_docs_delete_own on storage.objects for delete to authenticated
      using (bucket_id = 'technician-documents' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  end if;
end $$;
