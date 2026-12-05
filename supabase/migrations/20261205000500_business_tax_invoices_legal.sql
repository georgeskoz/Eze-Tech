-- Business accounts, sales tax, invoices with the 70/30 split, and terms/privacy acceptance (Georges, Dec 2026).
-- TODO(accountant): confirm tax treatment per province/state and who is the supplier of record before launch.

-- ---------- business accounts ----------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  legal_name text not null check (char_length(legal_name) between 2 and 200),
  billing_email text,
  phone text,
  address_text text,
  country_code char(2),
  region_code text,
  -- The customer's own tax numbers, printed on invoices when given.
  gst_number text,
  qst_number text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();

-- Contact people of a business who can request support on its behalf.
create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  job_title text,
  can_request boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (organization_id, profile_id)
);
create index organization_members_profile_idx on public.organization_members (profile_id);

-- A contact who hasn't signed up yet; they join the business automatically when they sign up with this email/phone.
create table public.organization_invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text,
  phone text,
  full_name text,
  job_title text,
  invited_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  check (email is not null or phone is not null)
);

create or replace function public.is_org_member(p_org uuid, p_owner_only boolean default false) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organization_members m
                 where m.organization_id = p_org and m.profile_id = auth.uid() and (not p_owner_only or m.role = 'owner'));
$$;

-- New sign-ups pick up pending business invites.
create or replace function public.accept_org_invites() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.organization_members (organization_id, profile_id, job_title)
  select i.organization_id, new.id, i.job_title
  from public.organization_invites i
  where i.accepted_at is null
    and ((new.email is not null and lower(i.email) = lower(new.email)) or (new.phone is not null and i.phone = new.phone))
  on conflict do nothing;
  update public.organization_invites set accepted_at = now()
  where accepted_at is null
    and ((new.email is not null and lower(email) = lower(new.email)) or (new.phone is not null and phone = new.phone));
  return new;
end $$;
create trigger profiles_accept_org_invites after insert on public.profiles
  for each row execute function public.accept_org_invites();

alter table public.jobs
  add column organization_id uuid references public.organizations (id),
  -- Province/state where the service is supplied (the customer's location); decides sales tax.
  add column tax_country_code char(2),
  add column tax_region_code text;

-- ---------- sales tax ----------
-- Rates are data so the admin/accountant can change them without a code change. rate is a percentage.
create table public.tax_rates (
  id uuid primary key default gen_random_uuid(),
  country_code char(2) not null,
  region_code text,                 -- null = whole country
  name text not null,               -- GST, QST, HST, PST...
  rate numeric(7, 4) not null check (rate >= 0 and rate < 100),
  registration_setting text,        -- platform_settings key holding Eze-Tech's registration number for this tax
  effective_from date not null default '2000-01-01',
  effective_to date,
  sort_order int not null default 0,
  note text
);
create index tax_rates_lookup_idx on public.tax_rates (country_code, region_code);

-- Tax lines for an amount supplied in a country/region on a date. Taxes are each on the pre-tax amount (QST has not
-- been compounded on GST since 2013). Rounded per line, half up.
create or replace function public.compute_taxes(p_country text, p_region text, p_amount_cents int, p_on date default current_date)
returns table (name text, rate numeric, amount_cents int, registration_setting text)
language sql stable set search_path = public as $$
  select t.name, t.rate, round(p_amount_cents * t.rate / 100.0)::int, t.registration_setting
  from public.tax_rates t
  where t.country_code = upper(p_country)
    and (t.region_code is null or t.region_code = upper(p_region))
    and t.effective_from <= p_on and (t.effective_to is null or t.effective_to > p_on)
    -- a region-specific row replaces a country-wide row with the same name
    and not (t.region_code is null and exists (
      select 1 from public.tax_rates r where r.country_code = t.country_code and r.region_code = upper(p_region)
        and r.name = t.name and r.effective_from <= p_on and (r.effective_to is null or r.effective_to > p_on)))
    and t.rate > 0
  order by t.sort_order, t.name;
$$;

-- ---------- invoices ----------
create sequence public.invoice_number_seq start 1001;

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  job_id uuid not null unique references public.jobs (id),
  customer_id uuid not null references public.profiles (id),
  organization_id uuid references public.organizations (id),
  technician_id uuid references public.technicians (id),
  issued_at timestamptz not null default now(),
  currency text not null,
  seller jsonb not null,            -- Eze-Tech's legal name, address and tax numbers at issue time
  bill_to jsonb not null,           -- customer or business, contact person
  lines jsonb not null,             -- [{description, quantity, unit_price_cents, amount_cents}]
  subtotal_cents int not null,
  tax_lines jsonb not null,         -- [{name, rate, amount_cents, registration_number}]
  tax_total_cents int not null,
  total_cents int not null,
  -- The split of the pre-tax price. Technicians keep 70% (Georges, Dec 2026); the rate is in platform_settings.
  technician_payout_cents int not null,
  platform_fee_cents int not null,
  status text not null default 'issued' check (status in ('issued', 'paid', 'void')),
  created_at timestamptz not null default now()
);
create index invoices_customer_idx on public.invoices (customer_id, issued_at desc);
create index invoices_org_idx on public.invoices (organization_id, issued_at desc);

create or replace function public.setting_text(p_key text) returns text
language sql stable security definer set search_path = public as $$
  select value #>> '{}' from public.platform_settings where key = p_key;
$$;

-- Issue the invoice for a completed job. Idempotent: returns the existing invoice if there is one.
create or replace function public.issue_invoice(p_job_id uuid) returns public.invoices
language plpgsql security definer set search_path = public as $$
declare
  v_inv public.invoices;
  v_job public.jobs;
  v_customer public.profiles;
  v_org public.organizations;
  v_share numeric := coalesce(public.setting_text('technician_share_percent')::numeric, 70);
  v_taxes jsonb;
  v_tax_total int;
  v_payout int;
begin
  select * into v_inv from public.invoices where job_id = p_job_id;
  if found then return v_inv; end if;

  select * into v_job from public.jobs where id = p_job_id;
  if v_job.price_cents is null then
    raise exception 'job % has no price', p_job_id;
  end if;
  select * into v_customer from public.profiles where id = v_job.customer_id;
  if v_job.organization_id is not null then
    select * into v_org from public.organizations where id = v_job.organization_id;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'rate', t.rate, 'amount_cents', t.amount_cents,
                    'registration_number', public.setting_text(t.registration_setting))), '[]'::jsonb),
         coalesce(sum(t.amount_cents), 0)::int
    into v_taxes, v_tax_total
  from public.compute_taxes(v_job.tax_country_code, v_job.tax_region_code, v_job.price_cents,
                            coalesce(v_job.completed_at, now())::date) t;

  v_payout := round(v_job.price_cents * v_share / 100.0)::int;

  insert into public.invoices (number, job_id, customer_id, organization_id, technician_id, currency, seller, bill_to, lines,
                               subtotal_cents, tax_lines, tax_total_cents, total_cents, technician_payout_cents, platform_fee_cents)
  values (
    'EZ-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.invoice_number_seq')::text, 6, '0'),
    v_job.id, v_job.customer_id, v_job.organization_id, v_job.assigned_technician_id, v_job.currency,
    jsonb_build_object('name', coalesce(public.setting_text('company_legal_name'), 'Eze-Tech'),
                       'address', public.setting_text('company_address'),
                       'email', public.setting_text('company_billing_email')),
    jsonb_strip_nulls(jsonb_build_object(
      'name', coalesce(v_org.legal_name, v_customer.full_name),
      'contact', case when v_org.id is not null then v_customer.full_name end,
      'email', coalesce(v_org.billing_email, v_customer.email),
      'phone', coalesce(v_org.phone, v_customer.phone),
      'address', coalesce(v_org.address_text, v_job.address_text),
      'gst_number', v_org.gst_number,
      'qst_number', v_org.qst_number)),
    jsonb_build_array(jsonb_build_object(
      'description', v_job.title || case when v_job.delivery_mode = 'remote' then ' (remote support)' else ' (on site)' end,
      'quantity', 1, 'unit_price_cents', v_job.price_cents, 'amount_cents', v_job.price_cents)),
    v_job.price_cents, v_taxes, v_tax_total, v_job.price_cents + v_tax_total,
    v_payout, v_job.price_cents - v_payout)
  returning * into v_inv;
  return v_inv;
end $$;

-- Every completed job gets its invoice automatically.
create or replace function public.jobs_issue_invoice() returns trigger
language plpgsql as $$
begin
  if new.status = 'completed' and old.status is distinct from new.status then
    perform public.issue_invoice(new.id);
  end if;
  return new;
end $$;
create trigger jobs_issue_invoice after update of status on public.jobs
  for each row execute function public.jobs_issue_invoice();

-- ---------- terms & privacy ----------
create table public.legal_documents (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('terms_customer', 'terms_technician', 'privacy')),
  language text not null default 'en' check (language in ('en', 'fr')),
  version text not null,
  title text not null,
  url text,
  is_current boolean not null default false,
  published_at timestamptz not null default now(),
  unique (kind, language, version)
);
create unique index legal_documents_one_current on public.legal_documents (kind, language) where is_current;

create table public.legal_acceptances (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  document_id uuid not null references public.legal_documents (id),
  accepted_at timestamptz not null default now(),
  user_agent text,
  primary key (profile_id, document_id)
);

-- Has this person accepted the current terms for their role and the privacy policy (any language version)?
create or replace function public.has_accepted_current_terms(p_profile uuid, p_role public.user_role)
returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from (values ('privacy'), (case when p_role = 'technician' then 'terms_technician' else 'terms_customer' end)) k(kind)
    where exists (select 1 from public.legal_documents d where d.kind = k.kind and d.is_current)
      and not exists (
        select 1 from public.legal_acceptances a join public.legal_documents d on d.id = a.document_id
        where a.profile_id = p_profile and d.kind = k.kind and d.is_current)
  );
$$;

-- ---------- row level security ----------
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.organization_invites enable row level security;
alter table public.tax_rates enable row level security;
alter table public.invoices enable row level security;
alter table public.legal_documents enable row level security;
alter table public.legal_acceptances enable row level security;

create policy orgs_read on public.organizations for select to authenticated using (public.is_org_member(id) or public.is_admin());
create policy orgs_owner_update on public.organizations for update to authenticated
  using (public.is_org_member(id, true)) with check (public.is_org_member(id, true));
create policy org_members_read on public.organization_members for select to authenticated
  using (public.is_org_member(organization_id) or public.is_admin());
create policy org_invites_read on public.organization_invites for select to authenticated
  using (public.is_org_member(organization_id, true) or public.is_admin());
create policy tax_rates_read on public.tax_rates for select to anon, authenticated using (true);
create policy tax_rates_admin on public.tax_rates for all to authenticated using (public.is_admin()) with check (public.is_admin());
-- Invoices: the customer, the owners of their business, and admins.
create policy invoices_read on public.invoices for select to authenticated using (
  customer_id = auth.uid()
  or (organization_id is not null and public.is_org_member(organization_id, true))
  or public.is_admin()
);
create policy legal_docs_read on public.legal_documents for select to anon, authenticated using (true);
create policy legal_docs_admin on public.legal_documents for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy legal_acceptances_self on public.legal_acceptances for select to authenticated
  using (profile_id = auth.uid() or public.is_admin());
create policy legal_acceptances_insert on public.legal_acceptances for insert to authenticated
  with check (profile_id = auth.uid());

-- Business members see the business's jobs (owners all of them; members their own, already covered).
create policy jobs_org_owner_read on public.jobs for select to authenticated
  using (organization_id is not null and public.is_org_member(organization_id, true));

revoke execute on function public.issue_invoice(uuid) from public, anon, authenticated;
