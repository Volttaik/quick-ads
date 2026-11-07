import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import QRCode from 'qrcode';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { errorMessage } from '../utils/errors.js';
import { dashboardPage, loginPage } from './ui.js';

const COOKIE = 'qa_owner';
const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_BODY = 16 * 1024;
const loginAttempts = new Map();
const revokedTokens = new Set();
let qrCache = { value: '', dataUrl: null };

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(body);
}

function sendHtml(response, status, html, headers = {}) {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(html),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    ...headers,
  });
  response.end(html);
}

function redirect(response, location, headers = {}) {
  response.writeHead(303, { location, 'cache-control': 'no-store', ...headers });
  response.end();
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('Request body is too large.'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

async function parseBody(request) {
  const raw = await readBody(request);
  const type = String(request.headers['content-type'] || '');
  if (type.includes('application/json')) {
    try {
      return raw ? JSON.parse(raw) : {};
    } catch {
      throw new Error('Invalid JSON payload.');
    }
  }
  const params = new URLSearchParams(raw);
  return Object.fromEntries(params.entries());
}

function parseCookies(request) {
  const header = String(request.headers.cookie || '');
  return Object.fromEntries(
    header
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf('=');
        return index < 0 ? [part, ''] : [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
      }),
  );
}

function sign(value) {
  return createHmac('sha256', config.ownerSessionSecret).update(value).digest('hex');
}

function issueToken() {
  const expires = Date.now() + SESSION_MS;
  return `${expires}.${sign(`owner.${expires}`)}`;
}

function validToken(token) {
  if (!token || typeof token !== 'string') return false;
  const [expiresRaw, received] = token.split('.');
  const expires = Number(expiresRaw);
  if (!Number.isFinite(expires) || expires < Date.now()) return false;
  const expected = Buffer.from(sign(`owner.${expiresRaw}`), 'utf8');
  const actual = Buffer.from(received || '', 'utf8');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function isSecure(request) {
  return config.publicUrl.startsWith('https://') || String(request.headers['x-forwarded-proto'] || '').split(',')[0] === 'https';
}

function cookieHeader(request, value, maxAgeSeconds) {
  const parts = [
    `${COOKIE}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecure(request)) parts.push('Secure');
  return parts.join('; ');
}

function isAuthed(request) {
  const token = parseCookies(request)[COOKIE];
  return Boolean(token) && !revokedTokens.has(token) && validToken(token);
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

function passwordMatches(input) {
  if (!config.ownerPassword) return false;
  const a = createHash('sha256').update(String(input || '')).digest();
  const b = createHash('sha256').update(config.ownerPassword).digest();
  return timingSafeEqual(a, b);
}

function rateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((at) => now - at < 15 * 60 * 1000);
  recent.push(now);
  loginAttempts.set(key, recent);
  return recent.length > 5;
}

async function qrDataUrl(qr) {
  if (!qr) return null;
  if (qrCache.value === qr) return qrCache.dataUrl;
  const dataUrl = await QRCode.toDataURL(qr, { margin: 1, width: 320, errorCorrectionLevel: 'M' });
  qrCache = { value: qr, dataUrl };
  return dataUrl;
}

export function createOwnerServer({ connection, processor, client }) {
  return createServer(async (request, response) => {
    const method = (request.method || 'GET').toUpperCase();
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const path = url.pathname;

    try {
      if (method === 'GET' && path === '/health') {
        sendJson(response, 200, {
          ok: true,
          whatsapp: connection.status,
          uptimeSeconds: Math.round(process.uptime()),
          queueWorker: Boolean(processor),
        });
        return;
      }

      const authed = isAuthed(request);

      if (method === 'GET' && (path === '/' || path === '/owner')) {
        if (!authed) {
          sendHtml(response, config.ownerPassword ? 200 : 503, loginPage({ configured: Boolean(config.ownerPassword) }));
          return;
        }
        sendHtml(response, 200, dashboardPage({ publicUrl: config.publicUrl }));
        return;
      }

      if (method === 'POST' && path === '/owner/login') {
        if (!config.ownerPassword) {
          sendHtml(response, 503, loginPage({ configured: false, error: 'OWNER_PASSWORD is not configured on this service.' }));
          return;
        }
        if (!sameOrigin(request)) {
          sendJson(response, 403, { error: 'Cross-origin request rejected.' });
          return;
        }
        if (rateLimited(request)) {
          sendHtml(response, 429, loginPage({ configured: true, error: 'Too many attempts. Try again in 15 minutes.' }));
          return;
        }
        const body = await parseBody(request);
        if (!passwordMatches(body.password)) {
          logger.warn({ ip: request.socket.remoteAddress }, 'owner login rejected');
          sendHtml(response, 401, loginPage({ configured: true, error: 'That password is incorrect.' }));
          return;
        }
        loginAttempts.delete(request.socket.remoteAddress || 'unknown');
        redirect(response, '/', { 'set-cookie': cookieHeader(request, issueToken(), SESSION_MS / 1000) });
        return;
      }

      if (path.startsWith('/owner/') && path !== '/owner/login') {
        if (!authed) {
          sendJson(response, 401, { error: 'Owner sign-in required.' });
          return;
        }
        if (method === 'POST' && !sameOrigin(request)) {
          sendJson(response, 403, { error: 'Cross-origin request rejected.' });
          return;
        }
      }

      if (method === 'POST' && path === '/owner/logout') {
        const token = parseCookies(request)[COOKIE];
        if (token) {
          revokedTokens.add(token);
          if (revokedTokens.size > 500) {
            for (const item of revokedTokens) {
              if (!validToken(item)) revokedTokens.delete(item);
            }
          }
        }
        redirect(response, '/', { 'set-cookie': cookieHeader(request, '', 0) });
        return;
      }

      if (method === 'GET' && path === '/owner/status') {
        const snapshot = connection.snapshot();
        let queue = null;
        let queueError = '';
        try {
          queue = await client.queueStats();
        } catch (error) {
          queueError = `Could not read the submission queue: ${errorMessage(error)}`;
        }
        const dataUrl = await qrDataUrl(snapshot.qr).catch(() => null);
        const { qr, ...safeSnapshot } = snapshot;
        sendJson(response, 200, {
          connection: { ...safeSnapshot, qrDataUrl: dataUrl },
          processor: processor.status(),
          queue,
          queueError,
          uptimeSeconds: Math.round(process.uptime()),
        });
        return;
      }

      if (method === 'POST' && path === '/owner/restart') {
        const body = await parseBody(request);
        const snapshot = await connection.restart({ clearSession: body.clearSession === true });
        sendJson(response, 200, { ok: true, connection: { status: snapshot.status } });
        return;
      }

      if (method === 'POST' && path === '/owner/pairing') {
        const body = await parseBody(request);
        try {
          const snapshot = await connection.requestPairingCode(body.phoneNumber);
          sendJson(response, 200, { ok: true, connection: { status: snapshot.status } });
        } catch (error) {
          sendJson(response, 409, { error: errorMessage(error) });
        }
        return;
      }

      if (method === 'POST' && path === '/owner/requeue') {
        const body = await parseBody(request);
        if (!body.id || typeof body.id !== 'string') {
          sendJson(response, 422, { error: 'Submission id is required.' });
          return;
        }
        await client.requeue(body.id);
        sendJson(response, 200, { ok: true });
        return;
      }

      sendJson(response, 404, { error: 'Route not found.' });
    } catch (error) {
      logger.error({ method, path, error: errorMessage(error) }, 'owner console request failed');
      if (!response.headersSent) sendJson(response, 500, { error: 'The service could not complete that request.' });
    }
  });
}
