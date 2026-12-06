-- Customer sign-up like Georges asked (Dec 2026): after the phone check the customer picks a Personal or Business
-- account, gives first and last name and email, and a home (or business) address entered as
-- country -> province/state -> city -> street -> postal/ZIP code.
-- Rollback:
--   alter table public.profiles drop column account_type, drop column first_name, drop column last_name;
--   alter table public.customer_addresses drop column country_code, drop column region_code, drop column city, drop column street, drop column postal_code;
--   alter table public.organizations drop column city, drop column street, drop column postal_code, drop column contact_name;

alter table public.profiles
  add column if not exists account_type text check (account_type in ('personal', 'business')),
  add column if not exists first_name text check (char_length(first_name) <= 80),
  add column if not exists last_name text check (char_length(last_name) <= 80);

alter table public.customer_addresses
  add column if not exists country_code char(2),
  add column if not exists region_code text check (char_length(region_code) <= 10),
  add column if not exists city text check (char_length(city) <= 100),
  add column if not exists street text check (char_length(street) <= 200),
  add column if not exists postal_code text check (char_length(postal_code) <= 12);

alter table public.organizations
  add column if not exists city text check (char_length(city) <= 100),
  add column if not exists street text check (char_length(street) <= 200),
  add column if not exists postal_code text check (char_length(postal_code) <= 12),
  add column if not exists contact_name text check (char_length(contact_name) <= 160);
