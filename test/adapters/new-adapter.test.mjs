// A new adapter touches the core nowhere: one adapter file and one preset entry give it a label, a threshold and a place on the bar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from '../../src/action.js';
import { arrange } from '../../src/presets/index.js';
import { createStubWriter } from '../stubs/writer.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-new-adapter-'));
fs.writeFileSync(path.join(root, 'fake.js'), `import { observe } from '${new URL('../../src/core/observation.js', import.meta.url).href}';
export default {
  id: 'fake', api_version: '1.0',
  metrics: { 'fake.gadgets': 'count', 'fake.extra': 'count' },
  facts: { 'fake.gadgets': { label: 'Gadgets sold', show_at: 3 }, 'fake.extra': { label: 'Extras' } },
  needs: { hosts: [], files: [], secrets: [] },
  async collect(ctx) { return { status: 'ok', observations: [observe('fake.gadgets', 4, 'count', ctx), observe('fake.extra', 4, 'count', ctx)] }; },
};
`);
const presets = { demo: { groups: [{ source: 'fake', metrics: ['fake.gadgets'] }] } };

test('a fake adapter file and one preset entry give a metric its label, its threshold and its place', async () => {
  const config = { version: '1.0', repository: 'o/r', shape: 'demo', sources: [{ id: 'f', adapter: './fake.js' }] };
  const r = await run({ config, root, shapes: ['demo'], arrange: (c) => arrange(c, presets), writer: createStubWriter(), today: '2026-11-02', env: {} });
  assert.equal(r.exit, 0, r.log.join('\n'));
  const byName = Object.fromEntries(r.entries.map((e) => [e.metric, e]));
  assert.equal(byName['fake.gadgets'].label, 'Gadgets sold');
  assert.equal(byName['fake.gadgets'].show_at, 3);
  assert.equal(byName['fake.gadgets'].display, '4', 'the threshold of the adapter, not the core default of 10');
  assert.equal(byName['fake.extra'].display, '< 10');
});

test('the core contract names no adapter, label or threshold', () => {
  const text = fs.readFileSync(new URL('../../src/core/contract.js', import.meta.url), 'utf8');
  for (const word of ['github', 'clonometer', 'ecosystems', 'BUILT_IN', 'DEFAULT_LABELS', 'DEFAULT_SHOW_AT_BY_METRIC']) assert.doesNotMatch(text.replace(/\s\/\/.*$/gm, ''), new RegExp(`\\b${word}\\b`), word);
});
