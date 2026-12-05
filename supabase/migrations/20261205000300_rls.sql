-- Row level security. The apps read directly through Supabase (RLS enforced); every state change goes through the API
-- (service role) or the security-definer RPCs above, so clients get few direct write grants.

alter table public.profiles enable row level security;
alter table public.service_categories enable row level security;
alter table public.skills enable row level security;
alter table public.technicians enable row level security;
alter table public.technician_skills enable row level security;
alter table public.customer_addresses enable row level security;
alter table public.jobs enable row level security;
alter table public.job_status_history enable row level security;
alter table public.job_offers enable row level security;
alter table public.job_transitions enable row level security;
alter table public.reviews enable row level security;
alter table public.payments enable row level security;
alter table public.device_tokens enable row level security;
alter table public.audit_log enable row level security;

-- Helpers that bypass RLS so jobs <-> job_offers policies don't recurse into each other.
create or replace function public.is_ringing_for_job(p_job_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.job_offers o where o.job_id = p_job_id and o.technician_id = auth.uid() and o.status = 'ringing');
$$;
create or replace function public.is_job_party(p_job_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.jobs j where j.id = p_job_id and (j.customer_id = auth.uid() or j.assigned_technician_id = auth.uid()));
$$;
create or replace function public.is_job_customer(p_job_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.jobs j where j.id = p_job_id and j.customer_id = auth.uid());
$$;

-- profiles
create policy profiles_self_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_self_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
-- role and is_blocked can't be changed by the user themselves
revoke update on public.profiles from authenticated;
grant update (full_name, phone, avatar_url, locale) on public.profiles to authenticated;

-- catalog: readable by everyone signed in
create policy categories_read on public.service_categories for select to anon, authenticated using (is_active or public.is_admin());
create policy skills_read on public.skills for select to anon, authenticated using (is_active or public.is_admin());
-- The admin sets categories, services and flat prices from the admin portal.
alter table public.services enable row level security;
alter table public.markets enable row level security;
alter table public.service_prices enable row level security;
create policy markets_read on public.markets for select to anon, authenticated using (is_active or public.is_admin());
create policy markets_admin_write on public.markets for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy prices_read on public.service_prices for select to anon, authenticated using (true);
create policy prices_admin_write on public.service_prices for all to authenticated using (public.is_admin()) with check (public.is_admin());
alter table public.platform_settings enable row level security;
create policy services_read on public.services for select to anon, authenticated using (is_active or public.is_admin());
create policy services_admin_write on public.services for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy categories_admin_write on public.service_categories for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy skills_admin_write on public.skills for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy settings_read on public.platform_settings for select to authenticated using (true);
create policy settings_admin_write on public.platform_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy transitions_read on public.job_transitions for select to authenticated using (true);

-- technicians: a tech sees their own row; customers see techs through the public_technician_cards view
create policy technicians_self_read on public.technicians for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy technicians_self_update on public.technicians for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.technicians from authenticated;
grant update (bio, service_radius_km, offers_onsite, offers_remote, ring_permission_granted) on public.technicians to authenticated;

create policy technician_skills_read on public.technician_skills for select to authenticated using (true);
create policy technician_skills_self_write on public.technician_skills for all to authenticated
  using (technician_id = auth.uid()) with check (technician_id = auth.uid() and verified = false);

-- Safe public card: no exact location, no counters, no verification internals.
create view public.public_technician_cards with (security_barrier = true) as
  select t.id, p.full_name, p.avatar_url, t.bio, t.offers_onsite, t.offers_remote,
         t.rating_avg, t.rating_count, t.jobs_completed,
         (t.identity_status = 'passed' and t.background_check_status = 'passed') as is_verified
  from public.technicians t join public.profiles p on p.id = t.id
  where t.status = 'approved' and not p.is_blocked;
grant select on public.public_technician_cards to authenticated;

-- addresses
create policy addresses_owner on public.customer_addresses for all to authenticated
  using (customer_id = auth.uid()) with check (customer_id = auth.uid());

-- jobs: customer, assigned tech, a tech currently being rung for it, and admins
create policy jobs_read on public.jobs for select to authenticated using (
  customer_id = auth.uid()
  or assigned_technician_id = auth.uid()
  or public.is_ringing_for_job(id)
  or public.is_admin()
);
-- Customers create jobs through the API, which copies the admin's price; no direct inserts from the apps.

create policy job_history_read on public.job_status_history for select to authenticated using (
  public.is_job_party(job_id)
  or public.is_admin()
);

-- offers: the tech sees their own rings; the customer sees offers on their job (for "ringing Alex..." UI)
create policy offers_read on public.job_offers for select to authenticated using (
  technician_id = auth.uid()
  or public.is_job_customer(job_id)
  or public.is_admin()
);

-- reviews: public read (they feed ratings), customer writes one for their own paid job
create policy reviews_read on public.reviews for select to authenticated using (true);
create policy reviews_insert on public.reviews for insert to authenticated with check (
  customer_id = auth.uid()
  and exists (select 1 from public.jobs j where j.id = reviews.job_id and j.customer_id = auth.uid()
              and j.assigned_technician_id = reviews.technician_id and j.status in ('completed', 'paid'))
);

create policy payments_read on public.payments for select to authenticated using (
  public.is_job_party(job_id)
  or public.is_admin()
);

create policy devices_owner on public.device_tokens for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy audit_admin_read on public.audit_log for select to authenticated using (public.is_admin());

-- RPCs: technicians call these directly from the app; dispatch internals are service-role only.
revoke execute on function public.find_candidate_technicians(uuid, numeric, int, interval) from public, anon, authenticated;
revoke execute on function public.create_job_offer(uuid, uuid, int, numeric, int, int, int) from public, anon, authenticated;
revoke execute on function public.expire_job_offers() from public, anon, authenticated;
revoke execute on function public.accept_job_offer(uuid, uuid) from public, anon;
revoke execute on function public.decline_job_offer(uuid, uuid, text) from public, anon;
grant execute on function public.accept_job_offer(uuid, uuid) to authenticated;
grant execute on function public.decline_job_offer(uuid, uuid, text) to authenticated;
grant execute on function public.update_my_location(double precision, double precision) to authenticated;
grant execute on function public.set_my_online(boolean) to authenticated;
