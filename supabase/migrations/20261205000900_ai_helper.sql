-- AI helper: one row per AI request, for per-person limits and cost tracking. The problem text itself is not stored here.
create table public.ai_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null default 'triage',
  model text,
  input_tokens int,
  output_tokens int,
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
create index ai_requests_user_idx on public.ai_requests (user_id, created_at desc);
alter table public.ai_requests enable row level security;
create policy ai_requests_admin_read on public.ai_requests for select to authenticated using (public.is_admin());
