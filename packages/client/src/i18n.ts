import { FR } from './fr.js';

/** App languages: English and Quebec French. */
export type Lang = 'en' | 'fr';

let current: Lang = 'en';
const listeners = new Set<() => void>();

/** The app's current language. Screens re-render through each app's useLang() hook when it changes. */
export const i18n = {
  get: (): Lang => current,
  set(lang: Lang) {
    if (lang === current) return;
    current = lang;
    for (const l of listeners) l();
  },
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
};

/**
 * Translate an English UI string. The English text is the key; French comes from the FR dictionary and falls back to
 * English if a string has no translation yet. `{name}` placeholders are filled from vars.
 */
export function t(en: string, vars?: Record<string, string | number | null | undefined>): string {
  const text = current === 'fr' ? (FR[en] ?? en) : en;
  return vars ? text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? '')) : text;
}

/** Money in the current language: $99.00 in English, 99,00 $ in French. */
export function locale(): string {
  return current === 'fr' ? 'fr-CA' : 'en-CA';
}
