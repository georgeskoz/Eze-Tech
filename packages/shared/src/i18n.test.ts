/**
 * Every English UI string the apps translate with t('...') must have a French (Quebec) version in
 * packages/client/src/fr.ts, and the French must keep the same {placeholders}.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FR } from '../../client/src/fr.js';

const root = join(__dirname, '..', '..', '..');
const sources = ['apps/customer/src', 'apps/technician/src', 'apps/admin/src'];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
}

/** Strings passed to t() directly, plus label tables whose values are passed to t() at runtime. */
export function keysIn(src: string): string[] {
  const keys: string[] = [];
  const lit = /\bt\(\s*(['"])((?:\\.|(?!\1).)*)\1/g;
  for (const m of src.matchAll(lit)) keys.push(m[2]!.replace(/\\(['"\\])/g, '$1'));
  // const STATUS_TEXT = { a: '...', ... } / LEVELS = ['', 'Basic', ...] / OUTCOME_TEXT, and 'done' messages passed to run().
  for (const block of src.matchAll(/const (?:[A-Z_]+_TEXT|LEVELS)[^=]*=\s*[[{]([\s\S]*?)[\]}];/g)) {
    for (const v of block[1]!.matchAll(/(['"])((?:(?!\1).)*)\1(?!\s*:)/g)) if (v[2]) keys.push(v[2]);
  }
  // Option lists: { value: 'x', label: 'Shown text' }
  for (const m of src.matchAll(/\blabel: (['"])((?:(?!\1).)+)\1/g)) keys.push(m[2]!);
  for (const m of src.matchAll(/run\([^;]*?,\s*(['"])((?:\\.|(?!\1).)+)\1\)/g)) keys.push(m[2]!);
  return keys;
}

const clientSrc = ['index.ts', 'packages.ts'].map((f) => readFileSync(join(root, 'packages/client/src', f), 'utf8')).join('\n');
const fromClient = [
  ...[...clientSrc.matchAll(/(?:label|detail): (['"])((?:(?!\1).)+)\1/g)].map((m) => m[2]!), // DOCUMENT_KINDS and the package tables
  ...[...clientSrc.matchAll(/^\s+\w+: '([^']+)',$/gm)].map((m) => m[1]!).filter((s) => / /.test(s)), // DISPUTE_REASONS
  // Labels the API sends for missing technician documents.
  'a government ID showing you can work in Canada or the USA',
  'a police background check',
  ' (required)',
];

/** Error messages the API sends back; the apps show them through t(), so they need French too. */
export function serverMessagesIn(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/(?:Exception|PaymentRequired)\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g)) out.push(m[2]!.replace(/\\(['"\\])/g, '$1'));
  for (const m of src.matchAll(/\bmessage: '([^']+)'/g)) out.push(m[1]!);
  return out;
}
const fromServer = files(join(root, 'apps/api/src')).flatMap((f) => serverMessagesIn(readFileSync(f, 'utf8')));

const all = new Set<string>([...fromServer, ...sources.flatMap((d) => files(join(root, d))).flatMap((f) => keysIn(readFileSync(f, 'utf8'))), ...fromClient]);

describe('French translations', () => {
  it('cover every app string', () => {
    const missing = [...all].filter((k) => !(k in FR));
    expect(missing).toEqual([]);
  });

  it('keep the same {placeholders}', () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    const wrong = Object.entries(FR).filter(([en, fr]) => ph(en) !== ph(fr)).map(([en]) => en);
    expect(wrong).toEqual([]);
  });
});
