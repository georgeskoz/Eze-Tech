-- Starting catalog. Categories from Georges (Dec 2026); the admin can rename, add, hide and re-price everything in the
-- admin portal. TODO(georges): confirm the service list and every price below (only the $99 Windows install is his).
insert into public.service_categories (slug, name, sort_order) values
  ('hardware-repair', 'Hardware repair', 1),
  ('software-repair', 'Software repair', 2),
  ('networking', 'Networking & Wi-Fi', 3),
  ('cyber-security', 'Cyber security', 4),
  ('web-development', 'Web development', 5),
  ('mobile-apps', 'Mobile apps', 6),
  ('freelancers', 'Freelancers', 7),
  ('phones-tablets', 'Phones & tablets', 8),
  ('smart-home-tv', 'Smart home & TV', 9),
  ('printers', 'Printers & peripherals', 10),
  ('data-recovery', 'Data recovery & backup', 11),
  ('cloud-email', 'Cloud, email & accounts', 12)
on conflict (slug) do nothing;

insert into public.skills (category_id, slug, name)
select c.id, s.slug, s.name
from (values
  ('hardware-repair', 'pc-hardware', 'PC & laptop hardware'),
  ('hardware-repair', 'mac-hardware', 'Mac hardware'),
  ('software-repair', 'windows', 'Windows'),
  ('software-repair', 'macos', 'macOS'),
  ('software-repair', 'virus-removal', 'Virus & malware removal'),
  ('networking', 'wifi', 'Wi-Fi setup & coverage'),
  ('networking', 'routers', 'Routers, modems & firewalls'),
  ('cyber-security', 'security-audit', 'Security checkups'),
  ('web-development', 'websites', 'Websites & WordPress'),
  ('mobile-apps', 'app-dev', 'Mobile app development'),
  ('freelancers', 'it-consulting', 'IT consulting'),
  ('phones-tablets', 'ios-devices', 'iPhone & iPad'),
  ('phones-tablets', 'android-devices', 'Android devices'),
  ('smart-home-tv', 'smart-home', 'Smart home & TV'),
  ('printers', 'printers', 'Printers & scanners'),
  ('data-recovery', 'data-recovery', 'Data recovery & backup'),
  ('cloud-email', 'email-cloud', 'Email, Microsoft 365 & Google Workspace')
) as s(category_slug, slug, name)
join public.service_categories c on c.slug = s.category_slug
on conflict (slug) do nothing;

-- Services (prices are per market, below).
insert into public.services (category_id, slug, name, description, delivery_modes, required_skill_ids, estimated_minutes, sort_order)
select c.id, v.slug, v.name, v.description, v.modes::public.delivery_mode[],
       array(select id from public.skills where slug = any (v.skills)), v.minutes, v.sort
from (values
  ('software-repair', 'windows-install', 'Windows 10/11 installation with updates', 'Clean install plus all Windows updates.', '{onsite,remote}', array['windows'], 120, 1),
  ('software-repair', 'virus-removal', 'Virus & malware removal', null, '{onsite,remote}', array['virus-removal'], 90, 2),
  ('software-repair', 'slow-computer', 'Slow computer tune-up', null, '{onsite,remote}', array['windows', 'macos'], 60, 3),
  ('hardware-repair', 'laptop-screen', 'Laptop screen replacement (labour)', 'Parts billed separately.', '{onsite}', array['pc-hardware'], 90, 1),
  ('hardware-repair', 'ssd-upgrade', 'SSD upgrade with data transfer (labour)', 'Parts billed separately.', '{onsite}', array['pc-hardware'], 120, 2),
  ('networking', 'wifi-setup', 'Wi-Fi setup or dead-zone fix', null, '{onsite}', array['wifi', 'routers'], 90, 1),
  ('networking', 'router-config', 'Router or modem configuration', null, '{onsite,remote}', array['routers'], 45, 2),
  ('cyber-security', 'security-checkup', 'Home or small-office security checkup', null, '{onsite,remote}', array['security-audit'], 120, 1),
  ('web-development', 'website-fix', 'Website fix (up to 1 issue)', null, '{remote}', array['websites'], 60, 1),
  ('mobile-apps', 'app-consult', 'App idea consultation (1 hour)', null, '{remote}', array['app-dev'], 60, 1),
  ('freelancers', 'it-consult', 'IT consultation (1 hour)', null, '{onsite,remote}', array['it-consulting'], 60, 1),
  ('phones-tablets', 'phone-setup', 'New phone setup & data transfer', null, '{onsite,remote}', array['ios-devices', 'android-devices'], 45, 1),
  ('smart-home-tv', 'tv-setup', 'TV & streaming setup', null, '{onsite}', array['smart-home'], 60, 1),
  ('printers', 'printer-setup', 'Printer setup', null, '{onsite,remote}', array['printers'], 45, 1),
  ('data-recovery', 'backup-setup', 'Backup setup', null, '{onsite,remote}', array['data-recovery'], 60, 1),
  ('cloud-email', 'email-setup', 'Email or Microsoft 365 setup', null, '{remote,onsite}', array['email-cloud'], 45, 1)
) as v(category_slug, slug, name, description, modes, skills, minutes, sort)
join public.service_categories c on c.slug = v.category_slug
on conflict (slug) do nothing;

-- Markets. TODO(georges): confirm which cities open first. Country rows are the fallback for any other city.
insert into public.markets (slug, name, kind, country_code, region, currency, timezone, center, radius_km) values
  ('ca', 'Canada', 'country', 'CA', null, 'cad', null, null, null),
  ('us', 'United States', 'country', 'US', null, 'usd', null, null, null),
  ('ottawa', 'Ottawa', 'city', 'CA', 'ON', 'cad', 'America/Toronto', 'SRID=4326;POINT(-75.6972 45.4215)', 30),
  ('gatineau', 'Gatineau', 'city', 'CA', 'QC', 'cad', 'America/Toronto', 'SRID=4326;POINT(-75.7013 45.4765)', 20),
  ('montreal', 'Montreal', 'city', 'CA', 'QC', 'cad', 'America/Toronto', 'SRID=4326;POINT(-73.5674 45.5019)', 35),
  ('toronto', 'Toronto', 'city', 'CA', 'ON', 'cad', 'America/Toronto', 'SRID=4326;POINT(-79.3832 43.6532)', 40),
  ('los-angeles', 'Los Angeles', 'city', 'US', 'CA', 'usd', 'America/Los_Angeles', 'SRID=4326;POINT(-118.2437 34.0522)', 50)
on conflict (slug) do nothing;

-- Flat prices in cents, in each market's currency. TODO(georges): every price is a placeholder except the $99
-- Windows install. Canada and US country prices apply in any city without its own price.
insert into public.service_prices (service_id, market_id, price_cents)
select s.id, m.id, v.price
from (values
  ('windows-install', 'ca', 9900), ('windows-install', 'us', 9900), ('windows-install', 'los-angeles', 12900),
  ('virus-removal', 'ca', 8900), ('virus-removal', 'us', 8900),
  ('slow-computer', 'ca', 7900), ('slow-computer', 'us', 7900),
  ('laptop-screen', 'ca', 12900), ('laptop-screen', 'us', 12900),
  ('ssd-upgrade', 'ca', 11900), ('ssd-upgrade', 'us', 11900),
  ('wifi-setup', 'ca', 9900), ('wifi-setup', 'us', 9900), ('wifi-setup', 'los-angeles', 12900),
  ('router-config', 'ca', 6900), ('router-config', 'us', 6900),
  ('security-checkup', 'ca', 14900), ('security-checkup', 'us', 14900),
  ('website-fix', 'ca', 9900), ('website-fix', 'us', 9900),
  ('app-consult', 'ca', 9900), ('app-consult', 'us', 9900),
  ('it-consult', 'ca', 8900), ('it-consult', 'us', 8900),
  ('phone-setup', 'ca', 5900), ('phone-setup', 'us', 5900),
  ('tv-setup', 'ca', 7900), ('tv-setup', 'us', 7900),
  ('printer-setup', 'ca', 5900), ('printer-setup', 'us', 5900),
  ('backup-setup', 'ca', 6900), ('backup-setup', 'us', 6900),
  ('email-setup', 'ca', 6900), ('email-setup', 'us', 6900)
) as v(service_slug, market_slug, price)
join public.services s on s.slug = v.service_slug
join public.markets m on m.slug = v.market_slug
on conflict do nothing;

-- Split of each job's pre-tax price (Georges, Dec 2026): technicians keep 70%, Eze-Tech keeps 30%.
-- TODO(georges): company legal name, address and tax registration numbers for invoices.
insert into public.platform_settings (key, value) values
  ('technician_share_percent', '70'),
  ('commission_percent', '30'),
  ('payment_methods', '["card"]'),
  -- Documents a technician must provide before approval (Georges, Dec 2026: photo ID + police check).
  ('technician_required_documents', '["government_id", "police_check", "selfie"]'),
  ('company_legal_name', '"Eze-Tech Inc. (TODO legal name)"'),
  ('company_address', '"TODO address"'),
  ('company_billing_email', '"billing@eze-tech.net"'),
  ('gst_hst_number', '"TODO GST/HST number"'),
  ('qst_number', '"TODO QST number"')
on conflict (key) do update set value = excluded.value;

-- Sales tax on services (rates checked Dec 2026, taxtips.ca / CDTFA). TODO(accountant): confirm, especially
-- BC/MB/SK PST on services and US states.
insert into public.tax_rates (country_code, region_code, name, rate, registration_setting, sort_order, note) values
  ('CA', null, 'GST', 5, 'gst_hst_number', 1, 'Federal GST everywhere without HST'),
  ('CA', 'QC', 'QST', 9.975, 'qst_number', 2, 'Quebec sales tax, not compounded on GST'),
  ('CA', 'ON', 'HST', 13, 'gst_hst_number', 1, 'Replaces GST in Ontario'),
  ('CA', 'NB', 'HST', 15, 'gst_hst_number', 1, null),
  ('CA', 'NL', 'HST', 15, 'gst_hst_number', 1, null),
  ('CA', 'PE', 'HST', 15, 'gst_hst_number', 1, null),
  ('CA', 'NS', 'HST', 14, 'gst_hst_number', 1, null),
  ('US', 'CA', 'Sales tax', 0, null, 1, 'California generally does not tax repair/installation labour (CDTFA Pub 108); parts would be taxable')
on conflict do nothing;

-- In HST provinces the HST row replaces GST: GST is skipped where an HST row exists for the region.
-- (handled below by a GST exclusion row: a 0% GST for each HST province)
insert into public.tax_rates (country_code, region_code, name, rate, sort_order, note)
select 'CA', r, 'GST', 0, 1, 'Included in HST' from unnest(array['ON', 'NB', 'NL', 'PE', 'NS']) r;

-- Terms and privacy policy. TODO(lawyer): drafts in docs/legal, to be reviewed and published at these addresses.
insert into public.legal_documents (kind, language, version, title, url, is_current) values
  ('terms_customer', 'en', '2026-12-draft', 'Terms of Service for Customers', 'https://eze-tech.net/legal/terms-customers', true),
  ('terms_technician', 'en', '2026-12-draft', 'Technician Services Agreement', 'https://eze-tech.net/legal/terms-technicians', true),
  ('privacy', 'en', '2026-12-draft', 'Privacy Policy', 'https://eze-tech.net/legal/privacy', true)
on conflict do nothing;

-- French names for the starting catalog (same as migration 001200, which runs before this seed).
update public.service_categories c set name_fr = v.fr from (values
  ('hardware-repair', 'Réparation de matériel'),
  ('software-repair', 'Réparation de logiciels'),
  ('networking', 'Réseau et Wi-Fi'),
  ('cyber-security', 'Cybersécurité'),
  ('web-development', 'Développement Web'),
  ('mobile-apps', 'Applications mobiles'),
  ('freelancers', 'Pigistes'),
  ('phones-tablets', 'Téléphones et tablettes'),
  ('smart-home-tv', 'Maison intelligente et télé'),
  ('printers', 'Imprimantes et périphériques'),
  ('data-recovery', 'Récupération et sauvegarde de données'),
  ('cloud-email', 'Infonuagique, courriel et comptes')
) as v(slug, fr) where c.slug = v.slug and c.name_fr is null;

update public.skills k set name_fr = v.fr from (values
  ('pc-hardware', 'Matériel PC et portables'),
  ('mac-hardware', 'Matériel Mac'),
  ('windows', 'Windows'),
  ('macos', 'macOS'),
  ('virus-removal', 'Suppression de virus et logiciels malveillants'),
  ('wifi', 'Installation et couverture Wi-Fi'),
  ('routers', 'Routeurs, modems et pare-feu'),
  ('security-audit', 'Vérifications de sécurité'),
  ('websites', 'Sites Web et WordPress'),
  ('app-dev', 'Développement d''applications mobiles'),
  ('it-consulting', 'Services-conseils en TI'),
  ('ios-devices', 'iPhone et iPad'),
  ('android-devices', 'Appareils Android'),
  ('smart-home', 'Maison intelligente et télé'),
  ('printers', 'Imprimantes et numériseurs'),
  ('data-recovery', 'Récupération et sauvegarde de données'),
  ('email-cloud', 'Courriel, Microsoft 365 et Google Workspace')
) as v(slug, fr) where k.slug = v.slug and k.name_fr is null;

update public.services s set name_fr = v.fr, description_fr = coalesce(s.description_fr, v.dfr) from (values
  ('windows-install', 'Installation de Windows 10/11 avec mises à jour', 'Installation propre et toutes les mises à jour Windows.'),
  ('virus-removal', 'Suppression de virus et logiciels malveillants', null),
  ('slow-computer', 'Optimisation d''un ordinateur lent', null),
  ('laptop-screen', 'Remplacement d''écran de portable (main-d''œuvre)', 'Pièces facturées en sus.'),
  ('ssd-upgrade', 'Ajout d''un SSD avec transfert des données (main-d''œuvre)', 'Pièces facturées en sus.'),
  ('wifi-setup', 'Installation Wi-Fi ou correction de zones mortes', null),
  ('router-config', 'Configuration de routeur ou de modem', null),
  ('security-checkup', 'Vérification de sécurité (maison ou petit bureau)', null),
  ('website-fix', 'Correction de site Web (1 problème)', null),
  ('app-consult', 'Consultation pour une idée d''application (1 heure)', null),
  ('it-consult', 'Consultation en TI (1 heure)', null),
  ('phone-setup', 'Configuration d''un nouveau téléphone et transfert des données', null),
  ('tv-setup', 'Installation de télé et de diffusion en continu', null),
  ('printer-setup', 'Installation d''imprimante', null),
  ('backup-setup', 'Mise en place de sauvegardes', null),
  ('email-setup', 'Configuration de courriel ou de Microsoft 365', null)
) as v(slug, fr, dfr) where s.slug = v.slug and s.name_fr is null;

-- Package delivery prices (same starting row as the 2026-12-23 migration, for a fresh database). TODO(georges): confirm.
insert into public.package_rates (market_id, base_cents, per_km_cents)
select id, 899, 110 from public.markets where kind = 'country' and country_code = 'CA'
on conflict do nothing;
