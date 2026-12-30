import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { loadAdapter } from '../../src/core/loader.js';

test('an adapter is checked once at load, however many sources use it', async () => {
  let reads = 0;
  const adapter = { get api_version() { reads += 1; return '1.0'; } };
  const adapters = { shared: adapter };
  await loadAdapter({ id: 'a', adapter: 'shared' }, '/tmp', adapters);
  await loadAdapter({ id: 'b', adapter: 'shared' }, '/tmp', adapters);
  assert.equal(reads, 1);
});

test('a refused adapter is checked again, never remembered as good', async () => {
  const adapters = { old: { api_version: '9.0' } };
  for (let i = 0; i < 2; i++) await assert.rejects(loadAdapter({ id: 'a', adapter: 'old' }, '/tmp', adapters), { code: 'UNSUPPORTED_VERSION' });
});

test('no file of src/core names a built-in adapter', async () => {
  const { ADAPTERS } = await import('../../src/adapters/index.js');
  const dir = new URL('../../src/core/', import.meta.url);
  for (const f of readdirSync(dir)) {
    // The shared store host `raw.githubusercontent.com` is a host, not an adapter: it is left out.
    const text = readFileSync(new URL(f, dir), 'utf8').replaceAll('raw.githubusercontent.com', 'the-store-host');
    for (const name of ['github', 'clonometer', 'ecosystems', ...Object.keys(ADAPTERS)].filter((n) => n !== 'json')) assert.doesNotMatch(text, new RegExp(name, 'i'), `${f} names ${name}`);
  }
});
