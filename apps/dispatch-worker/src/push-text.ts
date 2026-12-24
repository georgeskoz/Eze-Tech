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
  // Packages
  'Your courier': 'Votre livreur',
  '{name} will deliver your package': '{name} livrera votre colis',
  'Please have it sealed and ready.': 'Veuillez le sceller et le garder prêt.',
  '{name} is going to the pickup': '{name} est en route vers la cueillette',
  'Follow them live in the app.': "Suivez la livraison en direct dans l'appli.",
  '{name} is at the pickup': '{name} est au point de cueillette',
  'Please hand over the package.': 'Veuillez remettre le colis.',
  'Package picked up': 'Colis ramassé',
  '{name} is taking it to the drop-off.': "{name} l'apporte à destination.",
  'Return finished': 'Retour terminé',
  'Delivery finished': 'Livraison terminée',
  'You earned {amount}.': 'Vous avez gagné {amount}.',
  'Your package is back': 'Votre colis est de retour',
  'It was returned to the pickup address. See the details in the app.': "Il a été retourné à l'adresse de cueillette. Voyez les détails dans l'appli.",
  'Package delivered': 'Colis livré',
  'See the proof of delivery in the app, and rate {name}.': "Voyez la preuve de livraison dans l'appli et évaluez {name}.",
  "Your courier can't make it": 'Votre livreur ne peut pas venir',
  "We're finding you another courier now.": 'Nous vous trouvons un autre livreur.',
  'No courier was available': "Aucun livreur n'était disponible",
  'Sorry, nobody nearby could take it. You were not charged.': "Désolé, personne à proximité n'a pu accepter. Rien ne vous a été facturé.",
  "The courier couldn't take your package": "Le livreur n'a pas pu prendre votre colis",
  'Open the app to see why. You were not charged.': "Ouvrez l'appli pour voir pourquoi. Rien ne vous a été facturé.",
  'Delivery cancelled': 'Livraison annulée',
  'The customer cancelled this delivery.': 'Le client a annulé cette livraison.',
  'Eze-Tech closed this delivery.': 'Eze-Tech a fermé cette livraison.',
  'Leave the package at the door': 'Laissez le colis à la porte',
  'The customer changed the drop-off. Take a photo once it is there.': 'Le client a modifié la remise. Prenez une photo une fois le colis déposé.',
  '{name} is at the drop-off': '{name} est arrivé à destination',
  'The package is about to be handed over.': 'Le colis est sur le point d’être remis.',
  "Your package couldn't be delivered": "Votre colis n'a pas pu être livré",
  'The courier is bringing it back to the pickup address.': "Le livreur le rapporte à l'adresse de cueillette.",
  'Eze-Tech: a courier is coming to pick up a package from you for {name}. Follow it here: {url}': 'Eze-Tech : un livreur vient ramasser un colis chez vous pour {name}. Suivez-le ici : {url}',
  'Eze-Tech: a package from {name} is on its way to you. Your handoff code and live tracking: {url}': 'Eze-Tech : un colis de {name} est en route vers vous. Votre code de remise et le suivi en direct : {url}',
  'Eze-Tech: a package from {name} is on its way to you. Live tracking: {url}': 'Eze-Tech : un colis de {name} est en route vers vous. Suivi en direct : {url}',
  'Eze-Tech: the package from {name} was delivered. Details: {url}': 'Eze-Tech : le colis de {name} a été livré. Détails : {url}',
  "Eze-Tech: we couldn't deliver the package from {name}, so it is going back. Details: {url}": "Eze-Tech : nous n'avons pas pu livrer le colis de {name}; il est retourné. Détails : {url}",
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
