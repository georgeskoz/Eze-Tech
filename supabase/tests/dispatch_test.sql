-- End-to-end dispatch checks. Run by run-local.sh against a fresh database.
\set ON_ERROR_STOP on
set client_min_messages = warning;
set search_path = public, extensions;

-- People: one customer, three techs near downtown, one far away.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'cust@test', '{"role":"customer","full_name":"Casey Customer"}'),
  ('00000000-0000-0000-0000-00000000a001', 'alex@test', '{"role":"technician","full_name":"Alex Near"}'),
  ('00000000-0000-0000-0000-00000000a002', 'bo@test', '{"role":"technician","full_name":"Bo Mid"}'),
  ('00000000-0000-0000-0000-00000000a003', 'cy@test', '{"role":"technician","full_name":"Cy Unskilled"}'),
  ('00000000-0000-0000-0000-00000000a004', 'di@test', '{"role":"technician","full_name":"Di Far"}'),
  ('00000000-0000-0000-0000-00000000e001', 'evil@test', '{"role":"admin","full_name":"Sneaky"}');

do $$ begin
  assert (select role from public.profiles where id = '00000000-0000-0000-0000-00000000e001') = 'customer',
    'sign-up metadata must never create an admin';
  assert (select count(*) from public.technicians) = 4, 'technician rows created on sign-up';
end $$;

update public.technicians set status = 'approved', is_online = true, last_location_at = now(),
  last_location = case id
    when '00000000-0000-0000-0000-00000000a001' then 'SRID=4326;POINT(-73.5670 45.5020)'::geography
    when '00000000-0000-0000-0000-00000000a002' then 'SRID=4326;POINT(-73.6000 45.5200)'::geography
    when '00000000-0000-0000-0000-00000000a003' then 'SRID=4326;POINT(-73.5680 45.5025)'::geography
    when '00000000-0000-0000-0000-00000000a004' then 'SRID=4326;POINT(-72.5000 46.3000)'::geography
  end;

insert into public.technician_skills (technician_id, skill_id, proficiency)
select t, s.id, 3 from unnest(array['00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-00000000a002','00000000-0000-0000-0000-00000000a004']::uuid[]) t
cross join public.skills s where s.slug in ('wifi', 'routers');

-- Job
insert into public.jobs (id, customer_id, title, required_skill_ids, location, status, price_cents, currency, tax_country_code, tax_region_code)
select '00000000-0000-0000-0000-000000000b01'::uuid, '00000000-0000-0000-0000-00000000c001', 'Wi-Fi keeps dropping',
       array(select id from public.skills where slug in ('wifi', 'routers')),
       'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'draft', 9900, 'cad', 'CA', 'QC';

do $$
declare
  v_job uuid := '00000000-0000-0000-0000-000000000b01';
  v_alex uuid := '00000000-0000-0000-0000-00000000a001';
  v_bo uuid := '00000000-0000-0000-0000-00000000a002';
  v_cy uuid := '00000000-0000-0000-0000-00000000a003';
  v_offer public.job_offers;
  v_offer2 public.job_offers;
  v_ids uuid[];
  v_ok boolean;
begin
  -- invalid transition is rejected
  begin
    update public.jobs set status = 'completed' where id = v_job;
    assert false, 'draft -> completed should fail';
  exception when check_violation then null;
  end;

  update public.jobs set status = 'searching' where id = v_job;

  -- nearby search: far tech excluded by radius; unskilled tech included with skill_fit 0 (TS filter drops it)
  select array_agg(technician_id order by distance_m) into v_ids from public.find_candidate_technicians(v_job, 25, 10);
  assert v_ids = array[v_alex, v_cy, v_bo], format('unexpected candidates %s', v_ids);
  assert (select skill_fit from public.find_candidate_technicians(v_job) where technician_id = v_alex) = 1, 'alex full fit';
  assert (select skill_fit from public.find_candidate_technicians(v_job) where technician_id = v_cy) = 0, 'cy no fit';

  -- ring Alex
  v_offer := public.create_job_offer(v_job, v_alex, 30);
  assert v_offer.id is not null, 'offer created';
  assert (select status from public.jobs where id = v_job) = 'offered', 'job offered';
  -- cannot ring a second tech at the same time
  v_offer2 := public.create_job_offer(v_job, v_bo, 30);
  assert v_offer2.id is null, 'only one live ring per job';

  -- Alex declines -> back to searching, and Alex is no longer a candidate
  perform set_config('request.jwt.claim.sub', v_bo::text, true);
  begin
    perform public.decline_job_offer(v_offer.id, v_alex);
    assert false, 'another tech must not answer for Alex';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  assert public.decline_job_offer(v_offer.id, v_alex, 'too far'), 'decline ok';
  assert (select status from public.jobs where id = v_job) = 'searching', 'back to searching after decline';
  assert not exists (select 1 from public.find_candidate_technicians(v_job) where technician_id = v_alex), 'alex excluded after decline';

  -- ring Bo, let it expire
  v_offer := public.create_job_offer(v_job, v_bo, 30);
  update public.job_offers set expires_at = now() - interval '1 second' where id = v_offer.id;
  assert not public.accept_job_offer(v_offer.id, v_bo), 'expired offer cannot be accepted';
  assert (select array_agg(x) from public.expire_job_offers() x) = array[v_job], 'expiry reopens job';
  assert (select status from public.job_offers where id = v_offer.id) = 'expired', 'offer expired';
  assert (select offers_expired from public.technicians where id = v_bo) = 1, 'expired counter';

  -- ring Cy (pretend customer picked them) and accept
  v_offer := public.create_job_offer(v_job, v_cy, 30);
  assert public.accept_job_offer(v_offer.id, v_cy), 'accept ok';
  assert not public.accept_job_offer(v_offer.id, v_cy), 'second accept is a no-op';
  assert (select assigned_technician_id from public.jobs where id = v_job) = v_cy, 'assigned';
  assert (select status from public.jobs where id = v_job) = 'accepted', 'accepted';
  assert (select count(*) from public.job_status_history where job_id = v_job) = 8,
    format('history rows %s', (select count(*) from public.job_status_history where job_id = v_job));

  -- busy tech is not a candidate for a new job
  insert into public.jobs (id, customer_id, title, location, status)
  values ('00000000-0000-0000-0000-000000000b02', '00000000-0000-0000-0000-00000000c001', 'Printer offline',
          'SRID=4326;POINT(-73.5674 45.5019)'::geography, 'searching');
  assert not exists (select 1 from public.find_candidate_technicians('00000000-0000-0000-0000-000000000b02') where technician_id = v_cy),
    'busy tech excluded';

  -- Cancelling withdraws the live ring
  v_offer := public.create_job_offer('00000000-0000-0000-0000-000000000b02', v_alex, 30);
  update public.jobs set status = 'cancelled' where id = '00000000-0000-0000-0000-000000000b02';
  assert (select status from public.job_offers where id = v_offer.id) = 'withdrawn', 'ring withdrawn on cancel';

  -- finish job 1 and review -> rating
  update public.jobs set status = 'en_route' where id = v_job;
  update public.jobs set status = 'arrived' where id = v_job;
  update public.jobs set status = 'in_progress' where id = v_job;
  update public.jobs set status = 'pending_completion' where id = v_job;
  update public.jobs set status = 'completed' where id = v_job;
  assert (select jobs_completed from public.technicians where id = v_cy) = 1, 'completed counter';

  -- Completing the job issued its invoice: $99 + GST 4.95 + QST 9.88 (Quebec), tech keeps 70% of the pre-tax price.
  assert (select subtotal_cents from public.invoices where job_id = v_job) = 9900, 'invoice subtotal';
  assert (select tax_total_cents from public.invoices where job_id = v_job) = 495 + 988,
    format('QC taxes %s', (select tax_lines from public.invoices where job_id = v_job));
  assert (select total_cents from public.invoices where job_id = v_job) = 11383, 'invoice total';
  assert (select technician_payout_cents from public.invoices where job_id = v_job) = 6930, 'tech keeps 70%';
  assert (select platform_fee_cents from public.invoices where job_id = v_job) = 2970, 'Eze-Tech keeps 30%';
  assert (select number from public.invoices where job_id = v_job) ~ '^EZ-\d{4}-\d{6}$', 'invoice number format';
  assert (public.issue_invoice(v_job)).id = (select id from public.invoices where job_id = v_job), 'issuing twice returns the same invoice';

  -- Other places: Ontario HST only; Alberta GST only; California labour untaxed.
  assert (select array_agg(name || ':' || amount_cents order by name) from public.compute_taxes('CA', 'ON', 9900)) = array['HST:1287'], 'ON';
  assert (select array_agg(name || ':' || amount_cents order by name) from public.compute_taxes('CA', 'AB', 9900)) = array['GST:495'], 'AB';
  assert (select count(*) from public.compute_taxes('US', 'CA', 12900)) = 0, 'California labour';
  insert into public.reviews (job_id, customer_id, technician_id, rating) values (v_job, '00000000-0000-0000-0000-00000000c001', v_cy, 5);
  assert (select rating_avg from public.technicians where id = v_cy) = 5.00, 'rating updated';

  -- Remote support: only techs who offer remote work, from anywhere (Di is ~120 km away), no location needed.
  update public.technicians set offers_remote = true where id = '00000000-0000-0000-0000-00000000a004';
  insert into public.jobs (id, customer_id, title, delivery_mode, service_id, price_cents, status)
  select '00000000-0000-0000-0000-000000000b03', '00000000-0000-0000-0000-00000000c001', 'Install Windows remotely', 'remote',
         s.id, 9900, 'searching'
  from public.services s where s.slug = 'windows-install';
  select array_agg(technician_id) into v_ids from public.find_candidate_technicians('00000000-0000-0000-0000-000000000b03');
  assert v_ids = array['00000000-0000-0000-0000-00000000a004'::uuid], format('remote candidates %s', v_ids);
  assert (select price_cents from public.jobs where id = '00000000-0000-0000-0000-000000000b03') = 9900, 'flat $99 price copied';

  -- On-site jobs must have an address; payments are card only.
  begin
    insert into public.jobs (customer_id, title, delivery_mode) values ('00000000-0000-0000-0000-00000000c001', 'No address', 'onsite');
    assert false, 'onsite job without location should fail';
  exception when check_violation then null;
  end;
  begin
    insert into public.payments (job_id, amount_cents, method) values (v_job, 9900, 'cash');
    assert false, 'cash payment should fail';
  exception when check_violation then null;
  end;

  -- Markets: the city you're standing in, else your country; prices are local and in local currency.
  assert (public.resolve_market(45.4215, -75.6972, 'CA')).slug = 'ottawa', 'downtown Ottawa';
  assert (public.resolve_market(45.4865, -75.7200, 'CA')).slug = 'gatineau', 'Gatineau (closer to Gatineau centre)';
  assert (public.resolve_market(34.05, -118.25, 'US')).slug = 'los-angeles', 'LA';
  assert (public.resolve_market(46.81, -71.21, 'CA')).slug = 'ca', 'Quebec City falls back to Canada';
  assert (public.resolve_market(48.85, 2.35, 'FR')) is null, 'no market in France yet';
  assert (select price_cents from public.service_price((select id from public.services where slug = 'windows-install'),
          (public.resolve_market(45.4215, -75.6972, 'CA')).id)) = 9900, 'Ottawa uses the Canada price';
  assert (select currency from public.service_price((select id from public.services where slug = 'windows-install'),
          (public.resolve_market(34.05, -118.25, 'US')).id)) = 'usd', 'LA in USD';
  assert (select price_cents from public.service_price((select id from public.services where slug = 'windows-install'),
          (public.resolve_market(34.05, -118.25, 'US')).id)) = 12900, 'LA city price overrides US price';
end $$;

-- Business accounts: an invited contact joins the business when they sign up; terms acceptance is tracked.
insert into public.organizations (id, legal_name, billing_email, created_by)
values ('00000000-0000-0000-0000-00000000f001', 'Acme Dental Inc.', 'ap@acme.test', '00000000-0000-0000-0000-00000000c001');
insert into public.organization_members (organization_id, profile_id, role)
values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000c001', 'owner');
insert into public.organization_invites (organization_id, email, full_name)
values ('00000000-0000-0000-0000-00000000f001', 'Front.Desk@acme.test', 'Front Desk');
insert into auth.users (id, email, raw_user_meta_data)
values ('00000000-0000-0000-0000-00000000c003', 'front.desk@acme.test', '{"full_name":"Fran Desk"}');
do $$ begin
  assert exists (select 1 from public.organization_members where profile_id = '00000000-0000-0000-0000-00000000c003'
                 and organization_id = '00000000-0000-0000-0000-00000000f001' and role = 'member'), 'invite accepted on sign-up';
  assert not public.has_accepted_current_terms('00000000-0000-0000-0000-00000000c003', 'customer'), 'terms not yet accepted';
  insert into public.legal_acceptances (profile_id, document_id)
  select '00000000-0000-0000-0000-00000000c003', id from public.legal_documents where kind in ('terms_customer', 'privacy') and is_current;
  assert public.has_accepted_current_terms('00000000-0000-0000-0000-00000000c003', 'customer'), 'customer terms accepted';
  assert not public.has_accepted_current_terms('00000000-0000-0000-0000-00000000c003', 'technician'), 'technician terms are separate';
end $$;

-- RLS: a customer sees their own jobs only, and cannot promote themselves
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a002', false);
do $$ begin
  assert (select count(*) from public.jobs) = 0, 'Bo (not involved anymore) sees no jobs';
  assert (select count(*) from public.invoices) = 0, 'Bo sees no invoices';
  assert (select count(*) from public.organizations) = 0, 'Bo sees no businesses';
  assert (select count(*) from public.public_technician_cards) = 1, 'card view follows RLS: a tech sees only their own card';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', false);
do $$ begin
  assert (select count(*) from public.jobs) = 3, 'customer sees own jobs';
  assert (select count(*) from public.invoices) = 1, 'customer sees their invoice';
  assert (select count(*) from public.service_prices) >= 30, 'customers can read the price list';
  begin
    update public.service_prices set price_cents = 1;
    assert not found, 'customers cannot change prices';
  end;
  begin
    insert into public.jobs (customer_id, title, location, price_cents)
    values (auth.uid(), 'Free job please', 'SRID=4326;POINT(-73.5 45.5)'::geography, 0);
    assert false, 'customers cannot insert jobs directly (price comes from the API)';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set role = 'admin' where id = auth.uid();
    assert false, 'role escalation must fail';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.job_messages (job_id, sender_id, body)
    select id, '00000000-0000-0000-0000-00000000a001', 'pretending to be the tech' from public.jobs limit 1;
    assert false, 'nobody can post a chat message as someone else';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

\echo 'ALL DISPATCH TESTS PASSED'
