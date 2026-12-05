const sessionCookie = '__Host-precheck-session';
const cookieScope = 'Path=/; HttpOnly; Secure; SameSite=Lax';
const sessionSeconds = 12 * 60 * 60;
const pagePaths = new Set(['/', '/entry', '/ready', '/lookup', '/result']);
const htmlType = 'text/html; charset=utf-8';
const maximumFormBytes = 4096;
const attempts = new Map();
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const hexDigest = /^[0-9a-f]{64}$/i;

function normalizePath(path) {
  const stem = path.replace(/\/$/, '').replace(/\.html$/, '');
  const page = !stem || stem === '/index' ? '/' : stem;
  return pagePaths.has(page) ? page : path;
}

function nextPage(path) {
  const page = normalizePath(path || '/');
  return pagePaths.has(page) ? page : '/';
}

function respond(request, body, status = 200, headers = {}) {
  return new Response(request.method === 'HEAD' ? null : body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...headers
    }
  });
}

function redirect(request, path, status, headers = {}) {
  return respond(request, null, status, { Location: path, ...headers });
}

function loginPage(request, next, error = '', status = 200, headers = {}) {
  return respond(request, renderLogin(next, error), status, { 'Content-Type': htmlType, ...headers });
}

function methodAllowed(request, allow) {
  return respond(request, 'Method not allowed', 405, { Allow: allow });
}

function sameOrigin(request) {
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  if (fetchSite) return fetchSite === 'same-origin';
  return request.headers.get('Origin') === new URL(request.url).origin;
}

function fromHex(hex) {
  return Uint8Array.from(hex.match(/../g), byte => Number.parseInt(byte, 16));
}

function toHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function credentials(env) {
  const secret = env.PRECHECK_SIGNING_KEY;
  const verifier = env.PRECHECK_LOGIN_VERIFIER;
  if (!hexDigest.test(secret) || !hexDigest.test(verifier)) return null;
  const key = await crypto.subtle.importKey('raw', fromHex(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  return { key, verifier: verifier.toLowerCase() };
}

function sessionMessage(verifier, expires, nonce) {
  return encoder.encode(`precheck:session:${verifier}:${expires}:${nonce}`);
}

async function authenticate(request, env) {
  const cookiePrefix = sessionCookie + '=';
  const cookie = request.headers.get('Cookie')?.split(';')
    .map(part => part.trim()).find(part => part.startsWith(cookiePrefix));
  const token = cookie?.slice(cookiePrefix.length).match(/^([0-9]{1,13})\.([0-9a-f]{32})\.([0-9a-f]{64})$/);
  if (!token) return false;
  const [, expires, nonce, signature] = token;
  if (Number(expires) <= Math.floor(Date.now() / 1000)) return false;
  const config = await credentials(env);
  return !!config && crypto.subtle.verify('HMAC', config.key, fromHex(signature), sessionMessage(config.verifier, expires, nonce));
}

async function makeSession(config) {
  const expires = Math.floor(Date.now() / 1000) + sessionSeconds;
  const nonce = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const signature = await crypto.subtle.sign('HMAC', config.key, sessionMessage(config.verifier, expires, nonce));
  return `${sessionCookie}=${expires}.${nonce}.${toHex(new Uint8Array(signature))}; Max-Age=${sessionSeconds}; ${cookieScope}`;
}

async function readForm(request) {
  const contentType = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/x-www-form-urlencoded' || Number(request.headers.get('Content-Length')) > maximumFormBytes) return null;
  const body = request.body?.getReader();
  if (!body) return null;
  const buffer = new Uint8Array(maximumFormBytes);
  let length = 0;
  try {
    while (true) {
      const { value, done } = await body.read();
      if (done) return new URLSearchParams(decoder.decode(buffer.subarray(0, length)));
      if (length + value.length > buffer.length) {
        void body.cancel().catch(() => {});
        return null;
      }
      buffer.set(value, length);
      length += value.length;
    }
  } catch {
    return null;
  } finally {
    body.releaseLock();
  }
}

function retryAfter(address) {
  if (!address || !/^[0-9a-f:.]{1,45}$/i.test(address)) return 0;
  const now = Date.now();
  const bucket = attempts.get(address);
  if (bucket && bucket.until > now) {
    if (bucket.count >= 6) return Math.ceil((bucket.until - now) / 1000);
    bucket.count += 1;
  } else {
    if (attempts.size >= 512) attempts.delete(attempts.keys().next().value);
    attempts.set(address, { until: now + 60_000, count: 1 });
  }
  return 0;
}

async function unlock(request, env) {
  if (request.method !== 'POST') return methodAllowed(request, 'POST');
  if (!sameOrigin(request)) return respond(request, 'Forbidden', 403);
  const form = await readForm(request);
  const next = nextPage(form?.get('next'));
  const password = form?.get('password');
  if (!password || password.length > 128) return loginPage(request, next, 'Enter a password.', 400);
  const config = await credentials(env);
  if (!config) return loginPage(request, next, 'Access is temporarily unavailable.', 503);
  const address = request.headers.get('CF-Connecting-IP');
  const wait = retryAfter(address);
  if (wait) return loginPage(request, next, 'Too many attempts. Try again in a minute.', 429, { 'Retry-After': String(wait) });
  const verified = await crypto.subtle.verify('HMAC', config.key, fromHex(config.verifier), encoder.encode('precheck:password:' + password));
  if (!verified) return loginPage(request, next, 'Incorrect password.', 401);
  attempts.delete(address);
  return redirect(request, next, 303, { 'Set-Cookie': await makeSession(config) });
}

function assetResponse(request, asset) {
  const headers = { 'Content-Type': asset.type };
  if (request.method === 'HEAD') return respond(request, null, 200, headers);
  const body = asset.base64 ? Uint8Array.from(atob(asset.data), char => char.charCodeAt(0)) : asset.data;
  return respond(request, body, 200, headers);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);
    const read = request.method === 'GET' || request.method === 'HEAD';
    if (path === '/login') {
      return read ? loginPage(request, nextPage(url.searchParams.get('next'))) : methodAllowed(request, 'GET, HEAD');
    }
    if (path === '/unlock') return unlock(request, env);
    const asset = Object.hasOwn(ASSETS, path) ? ASSETS[path] : null;
    const lock = path === '/lock';
    if (!asset && !lock) return respond(request, 'Not found', 404);
    if (path === '/access.css') return read ? assetResponse(request, asset) : methodAllowed(request, 'GET, HEAD');
    if (!await authenticate(request, env)) {
      if (pagePaths.has(path) && read) return redirect(request, '/login?next=' + encodeURIComponent(path), 302);
      return respond(request, 'Unauthorized', 401);
    }
    if (lock) {
      if (request.method !== 'POST') return methodAllowed(request, 'POST');
      if (!sameOrigin(request)) return respond(request, 'Forbidden', 403);
      return redirect(request, '/login', 303, { 'Set-Cookie': `${sessionCookie}=; Max-Age=0; ${cookieScope}` });
    }
    if (!read) return methodAllowed(request, 'GET, HEAD');
    if (path !== url.pathname) return redirect(request, path, 302);
    return assetResponse(request, asset);
  }
};
