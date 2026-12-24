import type { DropoffMethod, PackageDirection, PackageStage } from '@eze/shared';

type Lang = 'en' | 'fr';
export interface TrackInfo {
  stage: PackageStage;
  direction: PackageDirection;
  deliverBy: Date;
  method: DropoffMethod;
  finishedAt: Date | null;
  customerName: string | null;
  courierName: string | null;
  vehicle: string | null;
  etaMinutes: number | null;
  pin: string | null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const HEAD: Record<PackageStage, [en: string, fr: string]> = {
  draft: ['Not sent yet', 'Pas encore envoyé'],
  searching: ['Finding a courier', "Recherche d'un livreur"],
  accepted: ['A courier is on it', "Un livreur s'en occupe"],
  to_pickup: ['Courier going to the pickup', 'Livreur en route vers la cueillette'],
  at_pickup: ['Courier at the pickup', 'Livreur au point de cueillette'],
  on_the_way: ['Your package is on the way', 'Votre colis est en route'],
  at_dropoff: ['The courier is here', 'Le livreur est arrivé'],
  returning: ['Going back to the sender', "Retour à l'expéditeur"],
  delivered: ['Delivered', 'Livré'],
  returned: ['Returned to the sender', "Retourné à l'expéditeur"],
  cancelled: ['Cancelled', 'Annulé'],
  expired: ['No courier was available', "Aucun livreur n'était disponible"],
};
const STEPS: [en: string, fr: string][] = [['Order placed', 'Commande passée'], ['Picked up', 'Ramassé'], ['At the address', "À l'adresse"], ['Delivered', 'Livré']];
const DONE_STEPS: Partial<Record<PackageStage, number>> = { on_the_way: 2, at_dropoff: 3, returning: 3, delivered: 4, returned: 3 };

const CSS = `*{box-sizing:border-box}body{margin:0;background:#f6f8f5;color:#16241c;font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{background:#1e5a3a;color:#fff;padding:28px 20px 56px;border-radius:0 0 32px 32px}main{max-width:480px;margin:-36px auto 0;padding:0 16px 40px}
.w{max-width:480px;margin:0 auto}.b{color:#f5d547;font-weight:700;font-size:14px}h1{font-size:28px;line-height:1.2;margin:8px 0 4px}
.c{background:#fff;border-radius:20px;padding:20px;margin-bottom:14px;box-shadow:0 1px 3px rgba(22,36,28,.1)}.m{color:#54645a}
.pin{font-size:44px;font-weight:800;letter-spacing:14px;text-align:center;background:#f5d547;border-radius:16px;padding:12px 0 12px 14px;margin:12px 0}
ol{list-style:none;margin:0;padding:0}li{padding:9px 0 9px 34px;position:relative;color:#54645a}li:before{content:"";position:absolute;left:4px;top:13px;width:14px;height:14px;border-radius:50%;border:2px solid #b9c7bd;background:#fff}
li.d{color:#16241c;font-weight:600}li.d:before{background:#1e5a3a;border-color:#1e5a3a}p{margin:6px 0}a{color:#1e5a3a}footer{font-size:13px;color:#54645a;text-align:center}`;

function shell(lang: Lang, title: string, sub: string, body: string, refresh: boolean) {
  return `<!doctype html><html lang="${lang === 'fr' ? 'fr-CA' : 'en-CA'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">${refresh ? '<meta http-equiv="refresh" content="30">' : ''}<title>${esc(title)} · Eze-Tech</title><style>${CSS}</style></head>
<body><header><div class="w"><div class="b">Eze-Tech</div><h1>${esc(title)}</h1><div>${esc(sub)}</div></div></header><main>${body}
<footer><a href="?lang=${lang === 'fr' ? 'en' : 'fr'}">${lang === 'fr' ? 'English' : 'Français'}</a></footer></main></body></html>`;
}

/** The live page the receiver (or the person handing the package over) opens from the text message. */
export function trackPage(p: TrackInfo, lang: Lang): string {
  const l = (en: string, fr: string) => (lang === 'fr' ? fr : en);
  // Time left rather than a clock time: we don't know which time zone the reader is in.
  const left = Math.ceil((p.deliverBy.getTime() - Date.now()) / 300_000) * 5;
  const expected = left <= 0 ? l('Running a little late', 'Un peu en retard')
    : left < 90 ? l(`Expected within ${left} min`, `Prévu d'ici ${left} min`) : l(`Expected within ${Math.ceil(left / 60)} h`, `Prévu d'ici ${Math.ceil(left / 60)} h`);
  const over = ['delivered', 'returned', 'cancelled', 'expired'].includes(p.stage);
  const from = p.customerName
    ? p.direction === 'sending' ? l(`${p.customerName} sent you a package`, `${p.customerName} vous envoie un colis`) : l(`${p.customerName} asked us to pick up a package from you`, `${p.customerName} nous a demandé de ramasser un colis chez vous`)
    : l('Package delivery', 'Livraison de colis');
  const cards: string[] = [];
  if (p.pin) {
    cards.push(`<div class="c"><b>${l('Your code', 'Votre code')}</b><div class="pin">${esc(p.pin)}</div><p class="m">${l(
      'Tell the courier this code only when the package is in your hands. Nobody from Eze-Tech will ask for it by phone or text.',
      "Donnez ce code au livreur seulement quand le colis est entre vos mains. Personne d'Eze-Tech ne vous le demandera par téléphone ni par texto.")}</p></div>`);
  }
  if (!over && p.stage !== 'returning') {
    const eta = p.stage === 'on_the_way' && p.etaMinutes != null ? l(`About ${p.etaMinutes} min away`, `À environ ${p.etaMinutes} min`) : expected;
    const how = p.direction !== 'sending' ? '' : p.method === 'curb' ? l('Please meet the courier outside.', "Veuillez rejoindre le livreur à l'extérieur.")
      : p.method === 'door' ? l('The courier will come to the door.', 'Le livreur viendra à la porte.') : l('The courier will leave it at the door and take a photo.', 'Le livreur le laissera à la porte et prendra une photo.');
    cards.push(`<div class="c"><b>${esc(eta)}</b>${how ? `<p class="m">${esc(how)}</p>` : ''}${p.courierName ? `<p>${l('Courier:', 'Livreur :')} ${esc(p.courierName)}${p.vehicle ? ` · ${esc(p.vehicle)}` : ''}</p>` : ''}</div>`);
  }
  if (p.stage !== 'cancelled' && p.stage !== 'expired') {
    const done = DONE_STEPS[p.stage] ?? 1;
    const steps = p.stage === 'returning' || p.stage === 'returned' ? [...STEPS.slice(0, 3), ['Returned to the sender', "Retourné à l'expéditeur"] as [string, string]] : STEPS;
    cards.push(`<div class="c"><ol>${steps.map((s, i) => `<li class="${i < (p.stage === 'returned' ? 4 : done) ? 'd' : ''}">${esc(l(...s))}</li>`).join('')}</ol></div>`);
  }
  return shell(lang, l(...HEAD[p.stage]), from, cards.join(''), !over);
}

export function trackGonePage(lang: Lang): string {
  const fr = lang === 'fr';
  return shell(lang, fr ? 'Ce lien ne fonctionne plus' : 'This link no longer works', fr ? "Demandez à la personne qui vous l'a envoyé." : 'Please ask the person who sent it to you.', '', false);
}
