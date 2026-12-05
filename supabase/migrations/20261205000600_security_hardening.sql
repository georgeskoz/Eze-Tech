-- Security hardening from the Supabase security advisor (first load into the hosted project, Dec 2026).

-- 1. Fixed search_path on trigger functions.
alter function public.set_updated_at() set search_path = public;
alter function public.jobs_guard_status() set search_path = public;
alter function public.jobs_initial_history() set search_path = public;
alter function public.jobs_withdraw_offers() set search_path = public;
alter function public.jobs_notify_dispatch() set search_path = public;
alter function public.jobs_issue_invoice() set search_path = public;

-- 2. Trigger-only functions can't be called through the API by anyone. (Triggers still fire: Postgres doesn't check
--    EXECUTE when a trigger runs.)
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.accept_org_invites() from public, anon, authenticated;
revoke execute on function public.reviews_refresh_rating() from public, anon, authenticated;

-- 3. Server-only helpers: the API (service role) and other security-definer functions use these, apps don't.
revoke execute on function public.setting_text(text) from public, anon, authenticated;
revoke execute on function public.has_accepted_current_terms(uuid, public.user_role) from public, anon, authenticated;

-- 4. Helpers used by signed-in RLS policies and technician RPCs: signed-in users only, not anonymous visitors.
--    is_admin() stays callable by anon because the public catalog policies use it.
revoke execute on function public.is_job_customer(uuid) from public, anon;
revoke execute on function public.is_job_party(uuid) from public, anon;
revoke execute on function public.is_ringing_for_job(uuid) from public, anon;
revoke execute on function public.is_org_member(uuid, boolean) from public, anon;
revoke execute on function public.set_my_online(boolean) from public, anon;
revoke execute on function public.update_my_location(double precision, double precision) from public, anon;
grant execute on function public.is_job_customer(uuid) to authenticated;
grant execute on function public.is_job_party(uuid) to authenticated;
grant execute on function public.is_ringing_for_job(uuid) to authenticated;
grant execute on function public.is_org_member(uuid, boolean) to authenticated;

-- 5. The technician card view runs with the caller's permissions, so it can never show more than RLS allows.
--    Customers get technician cards through the API (GET /jobs/:id/candidates), which uses the service role.
alter view public.public_technician_cards set (security_invoker = true);
