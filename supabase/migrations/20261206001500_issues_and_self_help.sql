-- Customer booking flow like the old Eze Tech app: after picking a service, the customer ticks what is going on
-- ("issues"), then sees suggested fixes for each one ("Did this solve the problem?") before hiring anyone.
-- Issues and fixes are written by the admin (English + Quebec French) in the admin portal. Starter text below.
-- Rollback: drop table public.issue_solutions; drop table public.service_issues; alter table public.jobs drop column issue_ids;

create table public.service_issues (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services (id) on delete cascade,
  name text not null check (length(name) between 2 and 120),
  name_fr text check (name_fr is null or length(name_fr) between 2 and 120),
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index service_issues_service_idx on public.service_issues (service_id, sort_order);

create table public.issue_solutions (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.service_issues (id) on delete cascade,
  title text not null check (length(title) between 2 and 120),
  title_fr text check (title_fr is null or length(title_fr) between 2 and 120),
  steps text not null check (length(steps) between 2 and 2000),
  steps_fr text check (steps_fr is null or length(steps_fr) between 2 and 2000),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index issue_solutions_issue_idx on public.issue_solutions (issue_id, sort_order);

-- Which issues the customer ticked, so the technician sees them with the request.
alter table public.jobs add column if not exists issue_ids uuid[] not null default '{}';

alter table public.service_issues enable row level security;
alter table public.issue_solutions enable row level security;
create policy service_issues_read on public.service_issues for select to anon, authenticated using (is_active or public.is_admin());
create policy service_issues_admin_write on public.service_issues for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy issue_solutions_read on public.issue_solutions for select to anon, authenticated using (
  exists (select 1 from public.service_issues i where i.id = issue_id and (i.is_active or public.is_admin())));
create policy issue_solutions_admin_write on public.issue_solutions for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Starter content (Georges edits it in the admin portal). Only added where the service exists and has no issues yet.
with seed(service_slug, sort, name, name_fr, sol_title, sol_title_fr, steps, steps_fr) as (values
  ('windows-install', 1, 'Computer won''t start Windows', 'L''ordinateur ne démarre pas Windows',
   'Restart and check the basics', 'Redémarrer et vérifier l''essentiel',
   E'1. Unplug USB keys, discs and external drives.\n2. Hold the power button 10 seconds, wait, then turn it on again.\n3. If you see "Automatic Repair", choose Advanced options > Startup Repair.',
   E'1. Débranchez clés USB, disques et disques externes.\n2. Maintenez le bouton d''alimentation 10 secondes, attendez, puis rallumez.\n3. Si « Réparation automatique » apparaît, choisissez Options avancées > Outil de redémarrage système.'),
  ('windows-install', 2, 'Windows is very slow or full of errors', 'Windows est très lent ou plein d''erreurs',
   'Run Windows Update and a restart', 'Lancer Windows Update et redémarrer',
   E'1. Open Settings > Windows Update and install everything.\n2. Restart the computer (Restart, not Shut down).\n3. If it is still slow, a clean reinstall usually fixes it.',
   E'1. Ouvrez Paramètres > Windows Update et installez tout.\n2. Redémarrez l''ordinateur (Redémarrer, pas Arrêter).\n3. Si c''est encore lent, une réinstallation complète règle généralement le problème.'),
  ('windows-install', 3, 'I want a fresh install on a new or used computer', 'Je veux une installation neuve sur un ordinateur neuf ou usagé',
   'Back up your files first', 'Sauvegardez d''abord vos fichiers',
   E'A fresh install erases the computer. Copy your photos, documents and passwords to a USB drive or the cloud before the technician arrives.',
   E'Une installation neuve efface l''ordinateur. Copiez vos photos, documents et mots de passe sur une clé USB ou dans le nuage avant l''arrivée du technicien.'),
  ('virus-removal', 1, 'Pop-ups or strange ads everywhere', 'Fenêtres surgissantes ou publicités étranges partout',
   'Remove unknown programs and browser add-ons', 'Retirer les programmes et extensions inconnus',
   E'1. Settings > Apps: uninstall programs you don''t recognize, installed recently.\n2. In your browser, remove extensions you didn''t add.\n3. Run a full scan with Windows Security.',
   E'1. Paramètres > Applications : désinstallez les programmes inconnus installés récemment.\n2. Dans votre navigateur, retirez les extensions que vous n''avez pas ajoutées.\n3. Lancez une analyse complète avec Sécurité Windows.'),
  ('virus-removal', 2, 'A message says my files are locked or I must pay', 'Un message dit que mes fichiers sont bloqués ou que je dois payer',
   'Disconnect and don''t pay', 'Déconnectez-vous et ne payez pas',
   E'1. Unplug the network cable or turn off Wi-Fi right away.\n2. Don''t pay and don''t call any number shown.\n3. Leave the computer on and book a technician.',
   E'1. Débranchez le câble réseau ou coupez le Wi-Fi tout de suite.\n2. Ne payez pas et n''appelez aucun numéro affiché.\n3. Laissez l''ordinateur allumé et réservez un technicien.'),
  ('slow-computer', 1, 'Takes a long time to start', 'Prend beaucoup de temps à démarrer',
   'Turn off startup apps', 'Désactiver les applications au démarrage',
   E'1. Press Ctrl + Shift + Esc to open Task Manager.\n2. Open Startup apps and disable what you don''t need.\n3. Restart.',
   E'1. Appuyez sur Ctrl + Maj + Échap pour ouvrir le Gestionnaire des tâches.\n2. Ouvrez Applications de démarrage et désactivez ce qui est inutile.\n3. Redémarrez.'),
  ('slow-computer', 2, 'Disk is almost full', 'Le disque est presque plein',
   'Free up space', 'Libérer de l''espace',
   E'1. Settings > System > Storage > Temporary files: remove them.\n2. Empty the Recycle Bin.\n3. Move big videos and photos to an external drive or the cloud.',
   E'1. Paramètres > Système > Stockage > Fichiers temporaires : supprimez-les.\n2. Videz la Corbeille.\n3. Déplacez les grosses vidéos et photos sur un disque externe ou dans le nuage.'),
  ('wifi-setup', 1, 'No internet at all', 'Aucun accès Internet',
   'Restart the modem and router', 'Redémarrer le modem et le routeur',
   E'1. Unplug the modem and router for 30 seconds.\n2. Plug the modem back in, wait 2 minutes, then the router.\n3. Check your provider''s website or app for an outage.',
   E'1. Débranchez le modem et le routeur 30 secondes.\n2. Rebranchez le modem, attendez 2 minutes, puis le routeur.\n3. Vérifiez sur le site ou l''appli de votre fournisseur s''il y a une panne.'),
  ('wifi-setup', 2, 'Wi-Fi is weak in some rooms', 'Le Wi-Fi est faible dans certaines pièces',
   'Move the router', 'Déplacer le routeur',
   E'Place the router up high, in the middle of the home, away from the microwave and thick walls. If it is still weak, a mesh system or extender may be needed.',
   E'Placez le routeur en hauteur, au centre du logement, loin du micro-ondes et des murs épais. Si c''est encore faible, un système maillé ou un répéteur peut être nécessaire.'),
  ('printer-setup', 1, 'Computer can''t find the printer', 'L''ordinateur ne trouve pas l''imprimante',
   'Check the Wi-Fi and restart both', 'Vérifier le Wi-Fi et redémarrer les deux',
   E'1. Make sure the printer is on the same Wi-Fi as the computer.\n2. Turn the printer and computer off and on.\n3. Settings > Printers > Add a printer.',
   E'1. Vérifiez que l''imprimante est sur le même Wi-Fi que l''ordinateur.\n2. Éteignez puis rallumez l''imprimante et l''ordinateur.\n3. Paramètres > Imprimantes > Ajouter une imprimante.')
),
ins_issue as (
  insert into public.service_issues (service_id, name, name_fr, sort_order)
  select s.id, seed.name, seed.name_fr, seed.sort
  from seed join public.services s on s.slug = seed.service_slug
  where not exists (select 1 from public.service_issues i where i.service_id = s.id)
  returning id, service_id, name
)
insert into public.issue_solutions (issue_id, title, title_fr, steps, steps_fr, sort_order)
select ii.id, seed.sol_title, seed.sol_title_fr, seed.steps, seed.steps_fr, 1
from ins_issue ii join public.services s on s.id = ii.service_id join seed on seed.service_slug = s.slug and seed.name = ii.name;
