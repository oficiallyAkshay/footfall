import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../../src/action.js';
import { createStubWriter } from '../stubs/writer.js';
import { createFetch, fixture } from '../stubs/fetch.js';

const root = new URL('../..', import.meta.url).pathname;
const fixtures = 'test/fixtures';
const paper = (name) => `./test/paper/adapters/${name}.js`;

const fetch = createFetch((u) => {
  if (u.hostname === 'api.npmjs.org') return { body: fixture('npm-downloads.json') };
  if (u.hostname === 'discord.com') return { body: fixture('discord-invite.json') };
  if (u.hostname === 'stats.example.com') return { body: fixture('json-document.json') };
  const page = Number(u.searchParams.get('page'));
  return { body: page === 1 ? fixture('releases-page-1.json') : page === 2 ? fixture('releases-page-2.json') : [] };
});

const config = {
  version: '1.0',
  repository: 'owner/tool',
  metrics: Object.fromEntries(['npm.downloads', 'discord.members', 'telemetry.installs', 'telemetry.runs', 'release_assets.downloads', 'custom.newsletter'].map((m) => [m, { show_at: 10 }])),
  sources: [
    { id: 'npm', adapter: paper('npm'), config: { package: 'example-package' } },
    { id: 'discord', adapter: paper('discord'), config: { invite: 'example' }, secrets: { bot: 'DISCORD_TOKEN' } },
    { id: 'telemetry', adapter: paper('telemetry'), config: { file: `${fixtures}/telemetry.json` } },
    { id: 'licence', adapter: paper('licence'), config: { file: `${fixtures}/LICENSE-sample.txt` } },
    { id: 'assets', adapter: paper('release-assets'), config: { repository: 'owner/tool' } },
    { id: 'json', adapter: 'json', config: { url: 'https://stats.example.com/doc.json', path: 'metrics.newsletter.subscribers', metric: 'custom.newsletter', kind: 'count', label: 'Newsletter' } },
  ],
};

test('the six paper adapters run against the contract with no change to the core', async () => {
  const writer = createStubWriter();
  const r = await run({ config, root, writer, fetch, today: '2026-11-02', env: { DISCORD_TOKEN: 'discord-test-token' } });
  assert.equal(r.exit, 0, r.log.join('\n'));
  assert.deepEqual(r.statuses.map((s) => s.status), Array(6).fill('ok'));
  const by = Object.fromEntries(r.entries.map((e) => [e.metric, e]));
  assert.deepEqual(
    [by['npm.downloads'].display, by['discord.members'].display, by['telemetry.installs'].display, by['telemetry.runs'].display, by['licence.name'].display, by['release_assets.downloads'].display, by['custom.newsletter'].display],
    ['1234', '87', '412', '3980', 'MIT License', '209', '64'],
  );
  assert.equal(by['licence.name'].kind, 'label');
  assert.equal('show_at' in by['licence.name'], false, 'a label has no threshold');
  assert.equal(by['telemetry.installs'].as_of, '2026-11-02', 'the telemetry adapter sets the date');
});

test('new adapter metric needs no core change: namespaced metrics reach the writer as they are', async () => {
  const writer = createStubWriter();
  await run({ config, root, writer, fetch, today: '2026-11-02', env: { DISCORD_TOKEN: 'x' } });
  assert.deepEqual(writer.writes[0].entries.map((e) => e.metric).sort(), ['custom.newsletter', 'discord.members', 'licence.name', 'npm.downloads', 'release_assets.downloads', 'telemetry.installs', 'telemetry.runs']);
});

test('custom json metric appears in the library result like any other metric', async () => {
  const r = await run({ config: { version: '1.0', repository: 'owner/tool', sources: [config.sources[5]] }, root, writer: createStubWriter(), fetch, today: '2026-11-02' });
  assert.equal(r.entries[0].metric, 'custom.newsletter');
  assert.equal(r.entries[0].label, 'Newsletter');
  assert.equal(r.entries[0].display, '64');
});

test('the Discord secret goes only to discord.com', async () => {
  await run({ config, root, writer: createStubWriter(), fetch, today: '2026-11-02', env: { DISCORD_TOKEN: 'discord-test-token' } });
  const withAuth = fetch.calls.filter((c) => c.headers.authorization);
  assert.ok(withAuth.length > 0);
  assert.ok(withAuth.every((c) => /^Bearer \S+$/.test(c.headers.authorization)), 'version 1 sends the bearer token only');
  assert.ok(withAuth.every((c) => new URL(c.url).hostname === 'discord.com'));
});

test('a telemetry inbox that is missing is a soft skip', async () => {
  const r = await run({ config: { version: '1.0', repository: 'o/r', sources: [{ id: 't', adapter: paper('telemetry'), config: { file: 'nowhere.json' } }] }, root, writer: createStubWriter(), fetch, today: '2026-11-02' });
  assert.equal(r.statuses[0].code, 'FILE_ABSENT');
  assert.equal(r.statuses[0].hard, false);
});

test('a telemetry inbox cannot read outside the repository', async () => {
  const r = await run({ config: { version: '1.0', repository: 'o/r', sources: [{ id: 't', adapter: paper('telemetry'), config: { file: '../outside.json' } }] }, root, writer: createStubWriter(), fetch, today: '2026-11-02' });
  assert.deepEqual([r.statuses[0].code, r.statuses[0].hard], ['PATH_ESCAPE', true]);
});
