// The one network path. It holds the declared hosts, refuses plain http, follows a redirect only inside the
// same host, and attaches a secret only to the host that secret is bound to.

import { AdapterError } from './contract.js';
import { retryOnce } from './retry.js';

const MAX_REDIRECTS = 5;
const MAX_RETRY_WAIT_MS = 60000;

const BEARER = Object.freeze({ header: 'authorization', prefix: 'Bearer ' });

// An abort or a timeout, told by the error name; a network failure can arrive wrapped, so the cause chain is read too.
const isStop = (e) => ['AbortError', 'TimeoutError'].includes(e?.name) || (e?.cause ? isStop(e.cause) : false);

// Version 1 carries the bearer token only: `auth` is 'bearer' or absent. Any other value cannot be bound to a host.
export function schemeOf(name, auth = 'bearer') {
  if (auth === 'bearer') return BEARER;
  throw new AdapterError('ADAPTER_LOAD', `secret ${name} declares an auth scheme Footfall cannot bind to a host`);
}

// secrets: { NAME: { value, host, auth? } }. Adapters name a secret in `opts.secret`.
export function createClient({ hosts, secrets = {}, fetch, log, timeoutMs = 15000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const allowed = new Set(hosts);
  const schemes = Object.fromEntries(Object.entries(secrets).map(([name, s]) => [name, schemeOf(name, s.auth)]));

  async function send(method, url, opts = {}) {
    let target = new URL(url);
    for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
      if (target.protocol !== 'https:') throw new AdapterError('INSECURE_URL', `refused non-https request to ${target.host}`);
      if (!allowed.has(target.hostname)) throw new AdapterError('HOST_NOT_DECLARED', `host ${target.hostname} is not declared`);
      const headers = { accept: 'application/json', 'user-agent': 'footfall', ...opts.headers };
      const timeout = opts.timeoutMs ?? timeoutMs;
      const bound = opts.secret ? secrets[opts.secret] : undefined;
      if (bound && bound.host === target.hostname) headers[schemes[opts.secret].header] = `${schemes[opts.secret].prefix}${bound.value}`;
      log(`${method} ${target.hostname}${target.pathname}`);
      let res;
      try {
        res = await fetch(target.href, { method, headers, redirect: 'manual', signal: AbortSignal.timeout(timeout), ...(opts.body === undefined ? {} : { body: opts.body }) });
      } catch (e) {
        if (isStop(e)) throw new AdapterError('TIMEOUT', `no answer from ${target.hostname}`);
        throw new AdapterError('BAD_RESPONSE', `could not reach ${target.hostname}`);
      }
      const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!location) return res;
      if (opts.noRedirect) throw new AdapterError('REDIRECT_FOREIGN', `redirect from ${target.hostname} refused for a POST`);
      const next = new URL(location, target);
      if (next.hostname !== target.hostname) throw new AdapterError('REDIRECT_FOREIGN', `redirect from ${target.hostname} to ${next.hostname} refused`);
      target = next;
    }
    throw new AdapterError('BAD_RESPONSE', 'too many redirects');
  }

  const get = (url, opts) => send('GET', url, opts);
  // A POST is never re-sent to a redirect target: the body would leave with it.
  const post = (url, opts) => send('POST', url, { ...opts, noRedirect: true });

  // GET and parse JSON; every failure is an AdapterError with a code from the error table.
  // A 429, or a 403 that says its limit is spent or names a wait, with a retry-after header waits that long (capped) and asks once more.
  const limited = (res) => res.status === 429 || (res.status === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.get('retry-after') !== null));
  const waitFor = ({ value: res }) => {
    if (!res || !limited(res) || res.headers.get('retry-after') === null) return null;
    const seconds = Number(res.headers.get('retry-after'));
    return Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds * 1000, MAX_RETRY_WAIT_MS) : null;
  };
  async function getJson(url, opts = {}) {
    const res = await retryOnce(() => get(url, opts), { sleep, delayFor: waitFor });
    if (limited(res)) throw new AdapterError('RATE_LIMITED', `rate limited by ${new URL(url).hostname}`);
    if (res.status === 401 || res.status === 403) throw new AdapterError(opts.secret ? 'SECRET_REJECTED' : 'BAD_RESPONSE', `status ${res.status} from ${new URL(url).hostname}`);
    if (res.status === 404) throw new AdapterError('NOT_FOUND', `not found at ${new URL(url).hostname}`);
    if (res.status !== 200) throw new AdapterError('BAD_RESPONSE', `status ${res.status} from ${new URL(url).hostname}`);
    try {
      return await res.json();
    } catch (e) {
      if (isStop(e)) throw new AdapterError('TIMEOUT', `body from ${new URL(url).hostname} came too slowly`);
      throw new AdapterError('BAD_RESPONSE', `unreadable body from ${new URL(url).hostname}`);
    }
  }

  return { get, post, getJson };
}
