import express from 'express';
import { Readable } from 'node:stream';
import worker from './dist/server/index.js';

const app = express();
const onVercel = process.env.VERCEL === '1';
app.disable('x-powered-by');

function toWebRequest(incoming) {
  const headers = new Headers(incoming.headers);
  const protocol = onVercel
    ? (headers.get('X-Forwarded-Proto') === 'http' ? 'http' : 'https')
    : (incoming.socket.encrypted ? 'https' : 'http');
  const host = headers.get('Host') ?? 'localhost';
  const path = incoming.originalUrl.startsWith('/') ? incoming.originalUrl : '/';
  const url = `${protocol}://${host}${path}`;

  // Supply the shared handler with the ingress IP, never the client header.
  const address = onVercel ? headers.get('X-Vercel-Forwarded-For') : incoming.socket.remoteAddress;
  headers.delete('CF-Connecting-IP');
  if (address) headers.set('CF-Connecting-IP', address);

  const method = incoming.method;
  const options = { method, headers };
  if (method !== 'GET' && method !== 'HEAD') {
    options.body = Readable.toWeb(incoming);
    options.duplex = 'half';
  }
  return new Request(url, options);
}

app.use(async (incoming, outgoing) => {
  try {
    const response = await worker.fetch(toWebRequest(incoming), {
      PRECHECK_LOGIN_VERIFIER: process.env.PRECHECK_LOGIN_VERIFIER,
      PRECHECK_SIGNING_KEY: process.env.PRECHECK_SIGNING_KEY
    });
    const body = response.body ? Buffer.from(await response.arrayBuffer()) : null;
    outgoing.status(response.status);
    for (const [name, value] of response.headers) {
      if (name !== 'set-cookie') outgoing.setHeader(name, value);
    }
    const cookies = response.headers.getSetCookie();
    if (cookies.length) outgoing.setHeader('Set-Cookie', cookies);
    outgoing.end(body);
  } catch {
    outgoing.status(500).set('Cache-Control', 'private, no-store').end('Unable to open Pre check.');
  }
});

export default app;
