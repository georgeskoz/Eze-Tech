/**
 * Stops clearly abusive messages and reviews before they are posted (the App Store requires a filter wherever people
 * write to each other). Kept short on purpose: only phrases with no innocent use in a tech-support chat. Everything
 * else is handled by reports and blocking.
 */
const PHRASES = [
  // threats
  '(?:i(?:\\s*will|\\s*ll|\\s*m\\s*going\\s*to|\\s*m\\s*gonna)|im\\s*gonna)\\s+(?:kill|rape|stab|shoot)\\s+(?:you|u|your)',
  'kill\\s+yourself', 'kys',
  'je\\s+vais\\s+te\\s+(?:tuer|violer)', 'va\\s+te\\s+(?:tuer|pendre)', 'suicide\\s*toi',
  // insults and slurs
  'fuck\\s+(?:you|u|off)', 'motherfucker', 'cunt', 'nigg(?:er|a)s?', 'faggots?', 'whore',
  'va\\s+te\\s+faire\\s+(?:foutre|enculer)', 'encule', 'fils\\s+de\\s+pute', 'sale\\s+(?:pute|negre|arabe|juif)', 'salope',
  // sexual
  '(?:send|show)\\s+(?:me\\s+)?(?:your\\s+)?(?:nudes?|tits|dick|pussy)', 'suck\\s+my', 'envoie\\s+(?:moi\\s+)?(?:des\\s+|tes\\s+)?nudes?', 'suce\\s+ma',
];
const RE = new RegExp(`(?:^| )(?:${PHRASES.join('|')})(?= |$)`);

export function isAbusive(text: string): boolean {
  const plain = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return RE.test(plain);
}
