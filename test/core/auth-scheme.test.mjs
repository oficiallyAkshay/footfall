import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../../src/core/client.js';

const build = (auth) => createClient({ hosts: ['a.example.com'], fetch: async () => ({}), log() {}, secrets: { s: { value: 'v', host: 'a.example.com', auth } } });
const refused = (auth, why) => assert.throws(() => build(auth), (e) => e.code === 'ADAPTER_LOAD', why);

test('version 1 carries the bearer token only: a named header, with or without a prefix, is refused', () => {
  refused({ header: 'x-api-key' }, 'header only');
  refused({ header: 'authorization', prefix: 'Bot ' }, 'header and prefix');
  refused('x-api-key', 'a string other than bearer');
  refused('Bearer', 'bearer in another case');
});

test('an auth scheme needing more than one header is refused (second reader probe, case 1)', () => {
  refused({ header: 'x-a', second: 'x-b' }, 'own extra member');
  refused({ header: 'x-a', headers: ['x-b'] }, 'headers member');
  const hidden = { header: 'x-a' };
  Object.defineProperty(hidden, 'second', { value: 'x-b', enumerable: false });
  refused(hidden, 'non-enumerable extra member');
  refused(Object.create({ header: 'x-a' }), 'inherited header');
});

test('an auth header that is not a header name the secret may use is refused (second reader probe, case 2)', () => {
  refused({ header: 'host' }, 'host');
  refused({ header: 'HOST' }, 'host in capitals');
  for (const header of [['x-a'], 'x-a x-b', 'x-a\r\nx-b', '', 5, undefined]) refused({ header }, `header ${JSON.stringify(header)}`);
  for (const prefix of ['Bot\r\n', 'Bot\nx: y', 5, ['Bot ']]) refused({ header: 'authorization', prefix }, `prefix ${JSON.stringify(prefix)}`);
});

test('the bearer scheme, named or left out, still builds', () => {
  assert.doesNotThrow(() => build('bearer'));
  assert.doesNotThrow(() => build(undefined));
});
