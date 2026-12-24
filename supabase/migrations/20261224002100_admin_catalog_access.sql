-- Table access for the admin portal's "Services & prices" and "Suggested fixes" pages.
-- The live project was created without automatic table access for signed-in users, so those pages could not read or save.
-- Row-level security still decides who can do what: everyone signed in can read the active catalog, only admins can change it.
-- Jobs, technicians, invoices, profiles and settings are NOT opened here: the portal gets them from the API.
grant select on public.markets, public.tax_rates, public.service_categories, public.services, public.service_prices,
  public.skills, public.service_issues, public.issue_solutions to authenticated;
grant insert, update, delete on public.service_categories, public.services, public.service_prices,
  public.skills, public.service_issues, public.issue_solutions to authenticated;
