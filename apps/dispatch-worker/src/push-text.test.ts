import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PUSH_FR, money, tr } from './push-text.js';

describe('push text', () => {
  it('has French for every notification string', () => {
    const src = readFileSync(join(__dirname, 'notifier.ts'), 'utf8');
    const keys = [...src.matchAll(/tr\(\w+, (['"])((?:(?!\1).)+)\1/g)].map((m) => m[2]!);
    // the accepted message picks one of two keys
    keys.push('{name} will connect with you shortly.', '{name} will head your way soon.', 'Return finished', 'Delivery finished');
    expect(keys.length).toBeGreaterThan(20);
    expect(keys.filter((k) => !(k in PUSH_FR))).toEqual([]);
  });

  it('fills placeholders and formats money per language', () => {
    expect(tr('fr', '{name} is on the way', { name: 'Alex' })).toBe('Alex est en route');
    expect(tr('en', '{name} is on the way', { name: 'Alex' })).toBe('Alex is on the way');
    expect(money(6930, 'cad', 'en')).toBe('$69.30');
    expect(money(6930, 'cad', 'fr').replace(/\s/g, ' ')).toBe('69,30 $');
  });
});
