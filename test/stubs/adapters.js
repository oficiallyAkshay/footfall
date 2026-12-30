// Small adapters that misbehave in one way each. makeRoot writes them as files into a temporary root,
// so the run tests load them by relative path, the way a third-party adapter is loaded.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The stub's observation is dated 2026-11-02, or the run day when that is earlier (a date after the run day is not an observation).
const obs = (extra = '') => `{ metric: 'stub.n', value: 5, kind: 'count', as_of: ctx.today < '2026-11-02' ? ctx.today : '2026-11-02', bound: 'exact', scope: 'stub', owner_excluded: false${extra} }`;
const ok = (extra) => `return { status: 'ok', observations: [${obs(extra)}] };`;
const secretNeed = "secrets: [{ name: 'token', host: 'api.example.com', required: true }]";

// name -> { api, needs, body }
const specs = {
  'old-major': { api: '2.0', body: ok() },
  'no-version': { api: undefined, body: ok() },
  'throws-plain': { body: "throw new Error('plain failure');" },
  'leaks-secret': { needs: secretNeed, body: 'throw new Error(`could not use ${ctx.secrets.token}`);' },
  'needs-secret': { needs: secretNeed, body: ok() },
  'bad-kind': { body: ok(", kind: 'gauge'") },
  undeclared: { body: ok(", metric: 'stub.other'") },
  malformed: { body: ok(', value: -1') },
  'not-a-list': { body: "return { status: 'ok', observations: 'none' };" },
  'bad-auth': { needs: "secrets: [{ name: 'token', host: 'api.example.com', required: false, auth: { header: 'x-a', second: 'x-b' } }]", body: ok() },
  'throws-run-code': { body: "throw Object.assign(new Error('not mine to raise'), { code: 'STORE_FAILED' });" },
  fine: { body: ok() },
  partial: { body: `return { status: 'partial', code: 'RATE_LIMITED', observations: [${obs()}] };` },
  'partial-hard-code': { body: `return { status: 'partial', code: 'SECRET_REJECTED', observations: [${obs()}] };` },
  'partial-unknown-code': { body: `return { status: 'partial', code: 'NOT_A_CODE', observations: [${obs()}] };` },
  'ok-with-code': { body: `return { status: 'ok', code: 'RATE_LIMITED', observations: [${obs()}] };` },
  'count-from-config': { body: ok(', value: ctx.config.value') },
  'no-default': { raw: 'export const x = 1;' },
};

export function makeRoot() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-adapters-')));
  for (const [name, s] of Object.entries(specs)) {
    const text = s.raw ?? `export default { api_version: ${JSON.stringify(s.api ?? (name === 'no-version' ? undefined : '1.0'))}, metrics: { 'stub.n': 'count' }, needs: { hosts: [], files: [], ${s.needs ?? 'secrets: []'} }, async collect(ctx) { ${s.body} } };`;
    fs.writeFileSync(path.join(root, `${name}.js`), text);
  }
  return root;
}
