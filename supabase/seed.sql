-- Development seed. TODO(georges): starting categories and launch city are placeholders.
insert into public.service_categories (slug, name, sort_order) values
  ('computers', 'Computers & laptops', 1),
  ('phones-tablets', 'Phones & tablets', 2),
  ('home-network', 'Home Wi-Fi & networking', 3),
  ('smart-home-tv', 'Smart home & TV', 4),
  ('printers', 'Printers & peripherals', 5),
  ('software-accounts', 'Software, email & accounts', 6)
on conflict (slug) do nothing;

insert into public.skills (category_id, slug, name)
select c.id, s.slug, s.name
from (values
  ('computers', 'windows-repair', 'Windows troubleshooting'),
  ('computers', 'mac-repair', 'Mac troubleshooting'),
  ('computers', 'virus-removal', 'Virus & malware removal'),
  ('computers', 'data-recovery', 'Data recovery & backup'),
  ('phones-tablets', 'iphone-setup', 'iPhone & iPad setup'),
  ('phones-tablets', 'android-setup', 'Android setup'),
  ('home-network', 'wifi-setup', 'Wi-Fi setup & coverage'),
  ('home-network', 'router-config', 'Router & modem configuration'),
  ('smart-home-tv', 'tv-mounting', 'TV & streaming setup'),
  ('smart-home-tv', 'smart-devices', 'Smart home devices'),
  ('printers', 'printer-setup', 'Printer setup & repair'),
  ('software-accounts', 'email-setup', 'Email & account recovery'),
  ('software-accounts', 'office-apps', 'Office & productivity apps')
) as s(category_slug, slug, name)
join public.service_categories c on c.slug = s.category_slug
on conflict (slug) do nothing;
