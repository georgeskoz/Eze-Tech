-- French (Quebec) names for the catalog. The apps show name_fr/description_fr to French-speaking users and fall back to
-- the English name when no French one is set. The admin edits both in Services & prices.
alter table public.service_categories add column if not exists name_fr text;
alter table public.skills add column if not exists name_fr text;
alter table public.services add column if not exists name_fr text, add column if not exists description_fr text;

-- Translations for the starting catalog (only fills names that are still empty).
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
