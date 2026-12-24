/** Push notification text in English and Quebec French. The recipient's language comes from their account (profiles.locale). */
export type Lang = 'en' | 'fr';

const FR: Record<string, string> = {
  'Remote support': 'Soutien à distance',
  '{n} min away': 'À {n} min',
  Nearby: 'À proximité',
  'New job: {title}': 'Nouvelle demande : {title}',
  'You earn {amount} · {where} · 30 seconds to accept': 'Vous gagnez {amount} · {where} · 30 secondes pour accepter',
  'Your customer': 'Votre client',
  'Your technician': 'Votre technicien',
  '{name} accepted your request': '{name} a accepté votre demande',
  '{name} will connect with you shortly.': '{name} communiquera avec vous sous peu.',
  '{name} will head your way soon.': '{name} sera bientôt en route.',
  '{name} is on the way': '{name} est en route',
  'Open the app to see how far away they are.': "Ouvrez l'appli pour voir à quelle distance se trouve le technicien.",
  '{name} has arrived': '{name} est arrivé',
  'Is everything working?': 'Tout fonctionne?',
  '{name} marked "{title}" as done. Please confirm in the app.': "{name} a indiqué que « {title} » est terminé. Veuillez confirmer dans l'appli.",
  'The customer says it is not finished yet': "Le client indique que ce n'est pas terminé",
  'Job confirmed': 'Service confirmé',
  '{title}: you earned {amount}.': '{title} : vous avez gagné {amount}.',
  'Thanks! Your invoice is ready': 'Merci! Votre facture est prête',
  'You can share or print it from the app. Please rate {name}.': "Vous pouvez la partager ou l'imprimer dans l'appli. Veuillez évaluer {name}.",
  'No technician was available': "Aucun technicien n'était disponible",
  'Sorry, nobody nearby could take it. Please try again in a few minutes.': "Désolé, personne à proximité n'a pu accepter. Veuillez réessayer dans quelques minutes.",
  'Your technician had to cancel': 'Votre technicien a dû annuler',
  'Please request help again and we will find someone else.': "Veuillez refaire une demande et nous trouverons quelqu'un d'autre.",
  'Job cancelled': 'Service annulé',
  'The customer cancelled "{title}".': 'Le client a annulé « {title} ».',
  'Your request was cancelled': 'Votre demande a été annulée',
  "Your technician can't take this job": 'Votre technicien ne peut pas prendre ce service',
  "We're finding you another technician now.": 'Nous vous trouvons un autre technicien.',
  'Open the app to choose another technician.': "Ouvrez l'appli pour choisir un autre technicien.",
};

export function tr(lang: Lang, en: string, vars?: Record<string, string | number | null | undefined>): string {
  const text = lang === 'fr' ? (FR[en] ?? en) : en;
  return vars ? text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? '')) : text;
}

export function money(cents: number | null, currency: string, lang: Lang = 'en') {
  if (cents == null) return '';
  return new Intl.NumberFormat(lang === 'fr' ? 'fr-CA' : 'en-CA', { style: 'currency', currency: currency.toUpperCase(), currencyDisplay: 'narrowSymbol' }).format(cents / 100);
}

export const PUSH_FR = FR;
