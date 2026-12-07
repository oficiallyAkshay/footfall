// A fake fetch for tests. The handler gets (URL, init) and returns { status?, body?, headers? }; no match gives 404.
// Every call is recorded in `calls` as { url, headers }.

import fs from 'node:fs';

const fixtures = new URL('../fixtures/', import.meta.url);
export const fixture = (name) => JSON.parse(fs.readFileSync(new URL(name, fixtures), 'utf8'));

export function createFetch(handler) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ url: u.href, method: init.method, headers: init.headers ?? {} });
    const r = (await handler(u, init)) ?? { status: 404, body: {} };
    return new Response(r.raw ?? JSON.stringify(r.body ?? null), { status: r.status ?? 200, headers: r.headers });
  };
  fetch.calls = calls;
  return fetch;
}
