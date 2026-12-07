import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { draw, source } from '../scripts/wordmark.mjs';

test('the committed wordmark is what its source draws, one outline per letter', () => {
  const spec = source();
  assert.equal(spec.glyphs.map((g) => g.letter).join(''), spec.label);
  assert.equal(draw(spec), fs.readFileSync(new URL('../assets/wordmark.svg', import.meta.url), 'utf8'));
});
