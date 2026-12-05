-- Realtime and scheduled jobs. Both are Supabase features; guarded so the migration also runs on plain Postgres.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.job_offers, public.jobs, public.job_status_history;
  end if;
end $$;

-- Backstop for the dispatch worker: expire stale rings every few seconds even if the worker is down.
-- pg_cron must be enabled in the Supabase dashboard (Database > Extensions) first.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('eze-expire-offers', '5 seconds', 'select public.expire_job_offers()');
    -- Searches with nobody found after 15 minutes give up.
    perform cron.schedule('eze-expire-searches', '* * * * *', $cron$
      update public.jobs set status = 'expired'
      where status = 'searching' and updated_at < now() - interval '15 minutes'
    $cron$);
  end if;
end $$;
