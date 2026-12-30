import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
const others = files('src').filter((f) => f.endsWith('.js') && f !== join('src', 'core', 'contract.js') && f !== join('src', 'core', 'flip.js'));

test('no other source file repeats the fresh test of an entry', () => {
  for (const f of others) assert.ok(!/isFresh\(/.test(readFileSync(f, 'utf8')), `${f} calls isFresh instead of isShown`);
});
