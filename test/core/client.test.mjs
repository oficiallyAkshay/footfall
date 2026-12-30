import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../../src/core/client.js';
import { ERRORS } from '../../src/core/contract.js';
import { createFetch } from '../stubs/fetch.js';

const make = (handler, extra = {}) => {
  const fetch = createFetch(handler);
  const lines = [];
  return { fetch, lines, client: createClient({ hosts: ['api.example.com', 'other.example.com'], fetch, log: (l) => lines.push(l), ...extra }) };
};
const rejectsWith = (p, c) => assert.rejects(p, (e) => e.code === c);

test('client refuses foreign redirect, undeclared host and plain http', async () => {
  const { client, fetch } = make((u) => (u.pathname === '/go' ? { status: 302, headers: { location: 'https://other.example.com/x' } } : { body: {} }));
  await rejectsWith(client.get('https://api.example.com/go'), 'REDIRECT_FOREIGN');
  await rejectsWith(client.get('https://evil.example.net/x'), 'HOST_NOT_DECLARED');
  await rejectsWith(client.get('http://api.example.com/x'), 'INSECURE_URL');
  assert.equal(fetch.calls.length, 1, 'only the first request of the redirect left the client');
});

test('client follows a redirect inside the same host and stops after too many', async () => {
  const { client } = make((u) => (u.pathname === '/a' ? { status: 301, headers: { location: '/b' } } : u.pathname === '/loop' ? { status: 301, headers: { location: '/loop' } } : { body: { ok: 1 } }));
  assert.deepEqual(await client.getJson('https://api.example.com/a'), { ok: 1 });
  await rejectsWith(client.get('https://api.example.com/loop'), 'BAD_RESPONSE');
});

test('client refuses a redirect to plain http', async () => {
  const { client } = make(() => ({ status: 302, headers: { location: 'http://api.example.com/x' } }));
  await rejectsWith(client.get('https://api.example.com/a'), 'INSECURE_URL');
});

test('secret sent only to its own host', async () => {
  const { client, fetch } = make(() => ({ body: {} }), { secrets: { token: { value: 'tok-123', host: 'api.example.com' } } });
  await client.get('https://api.example.com/a', { secret: 'token' });
  await client.get('https://other.example.com/a', { secret: 'token' });
  await client.get('https://api.example.com/b');
  assert.equal(fetch.calls[0].headers.authorization, 'Bearer tok-123');
  assert.equal(fetch.calls[1].headers.authorization, undefined);
  assert.equal(fetch.calls[2].headers.authorization, undefined);
});

test('a secret declared as bearer goes as a bearer token, and still only to its own host', async () => {
  const { client, fetch } = make(() => ({ body: {} }), { secrets: { key: { value: 'key-456', host: 'api.example.com', auth: 'bearer' } } });
  await client.get('https://api.example.com/b', { secret: 'key' });
  await client.get('https://other.example.com/c', { secret: 'key' });
  assert.equal(fetch.calls[0].headers.authorization, 'Bearer key-456');
  assert.equal(fetch.calls[1].headers.authorization, undefined);
});

test('a scheme the client cannot bind to a host is refused when the client is built', () => {
  for (const auth of ['query', { query: 'key' }, { header: 'authorization', prefix: 'Bot ' }, { header: 'x-api-key' }, { header: 'x-a', second: 'x-b' }]) {
    assert.throws(() => make(() => ({ body: {} }), { secrets: { s: { value: 'v', host: 'api.example.com', auth } } }), (e) => e.code === 'ADAPTER_LOAD', JSON.stringify(auth));
  }
});

test('client maps statuses and bad bodies to error codes', async () => {
  const table = { 429: 'RATE_LIMITED', 404: 'NOT_FOUND', 500: 'BAD_RESPONSE', 403: 'BAD_RESPONSE', 401: 'BAD_RESPONSE' };
  for (const [status, expected] of Object.entries(table)) {
    const { client } = make(() => ({ status: Number(status), body: {} }));
    await rejectsWith(client.getJson('https://api.example.com/a'), expected);
  }
  const limited = make(() => ({ status: 403, body: {}, headers: { 'x-ratelimit-remaining': '0' } }));
  await rejectsWith(limited.client.getJson('https://api.example.com/a'), 'RATE_LIMITED');
  const rejected = make(() => ({ status: 401, body: {} }), { secrets: { token: { value: 't', host: 'api.example.com' } } });
  await rejectsWith(rejected.client.getJson('https://api.example.com/a', { secret: 'token' }), 'SECRET_REJECTED');
  const garbled = make(() => ({ raw: 'not json' }));
  await rejectsWith(garbled.client.getJson('https://api.example.com/a'), 'BAD_RESPONSE');
});

test('only an abort or a timeout of the fetch is TIMEOUT', async () => {
  const failing = (err) => createClient({ hosts: ['api.example.com'], fetch: async () => { throw err; }, log() {} });
  for (const name of ['AbortError', 'TimeoutError']) {
    await rejectsWith(failing(new DOMException('stopped', name)).get('https://api.example.com/a'), 'TIMEOUT');
  }
  await rejectsWith(failing(new Error('slow', { cause: new DOMException('stopped', 'TimeoutError') })).get('https://api.example.com/a'), 'TIMEOUT');
});

test('a body that stops arriving in time is TIMEOUT, a garbled one stays BAD_RESPONSE', async () => {
  const reading = (err) => createClient({ hosts: ['api.example.com'], fetch: async () => ({ status: 200, headers: new Headers(), json: async () => { throw err; } }), log() {} });
  await rejectsWith(reading(new DOMException('stopped', 'TimeoutError')).getJson('https://api.example.com/a'), 'TIMEOUT');
  await rejectsWith(reading(new DOMException('stopped', 'AbortError')).getJson('https://api.example.com/a'), 'TIMEOUT');
  await rejectsWith(reading(new SyntaxError('Unexpected token')).getJson('https://api.example.com/a'), 'BAD_RESPONSE');
});

test('any other fetch rejection is a hard failure, not a skip', async () => {
  const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
  for (const err of [new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND gone.example.com') }), refused, new Error('boom')]) {
    const client = createClient({ hosts: ['api.example.com'], fetch: async () => { throw err; }, log() {} });
    await assert.rejects(client.get('https://api.example.com/a'), (e) => e.code !== 'TIMEOUT' && ERRORS[e.code].exit !== 0 && e.code === 'BAD_RESPONSE');
  }
});

test('the request log holds the host and path, never the query or a secret', async () => {
  const { client, lines } = make(() => ({ body: {} }), { secrets: { token: { value: 'tok-123', host: 'api.example.com' } } });
  await client.get('https://api.example.com/a?q=secret-query', { secret: 'token' });
  assert.deepEqual(lines, ['GET api.example.com/a']);
});

test('client waits for retry-after on a 429 and succeeds on the second try', async () => {
  let n = 0;
  const slept = [];
  const { client, fetch } = make(() => (++n === 1 ? { status: 429, headers: { 'retry-after': '3' } } : { body: { ok: 1 } }), { sleep: async (ms) => { slept.push(ms); } });
  assert.deepEqual(await client.getJson('https://api.example.com/a'), { ok: 1 });
  assert.deepEqual(slept, [3000]);
  assert.equal(fetch.calls.length, 2);
});

test('client caps the retry wait and fails when the second try is limited too', async () => {
  const slept = [];
  const { client, fetch } = make(() => ({ status: 429, headers: { 'retry-after': '9999' } }), { sleep: async (ms) => { slept.push(ms); } });
  await rejectsWith(client.getJson('https://api.example.com/a'), 'RATE_LIMITED');
  assert.deepEqual(slept, [60000]);
  assert.equal(fetch.calls.length, 2);
});

test('client retries a 403 that names a wait once, after that wait', async () => {
  let n = 0;
  const slept = [];
  const { client, fetch } = make(() => (++n === 1 ? { status: 403, headers: { 'retry-after': '7' } } : { body: { ok: 1 } }), { sleep: async (ms) => { slept.push(ms); } });
  assert.deepEqual(await client.getJson('https://api.example.com/a'), { ok: 1 });
  assert.deepEqual(slept, [7000]);
  assert.equal(fetch.calls.length, 2);
});
