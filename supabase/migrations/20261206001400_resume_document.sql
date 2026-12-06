-- Technicians can also upload a resume (CV). Optional; approval still needs only the required documents.
alter table public.technician_documents drop constraint if exists technician_documents_kind_check;
alter table public.technician_documents add constraint technician_documents_kind_check
  check (kind in ('government_id', 'certification', 'insurance', 'police_check', 'resume', 'other'));
