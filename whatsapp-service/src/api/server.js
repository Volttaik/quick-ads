import { createServer } from 'node:http';
import { logger } from '../logger.js';
import { errorMessage, HttpError } from '../utils/errors.js';
import { verifySignature } from './client.js';

const MAX_BODY_BYTES = 512 * 1024;

function jsonResponse(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(body);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'Request body is too large.'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function parseJson(body) {
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw new HttpError(400, 'Invalid JSON payload.');
  }
}

function requireString(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(422, `${name} is required.`);
  return value.trim();
}

export function createApiServer({ connection, runner }) {
  return createServer(async (request, response) => {
    const started = Date.now();
    const method = (request.method || 'GET').toUpperCase();
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const path = url.pathname;

    try {
      if (method === 'GET' && path === '/health') {
        jsonResponse(response, 200, {
          ok: true,
          whatsapp: connection.status,
          uptimeSeconds: Math.round(process.uptime()),
        });
        return;
      }

      const body = await readBody(request);
      const timestamp = request.headers['x-quickads-timestamp'];
      const received = request.headers['x-quickads-signature'];
      if (!verifySignature({ timestamp, received, method, path, body })) {
        throw new HttpError(401, 'Invalid or expired service signature.');
      }

      if (method === 'GET' && path === '/connection') {
        jsonResponse(response, 200, connection.snapshot());
        return;
      }

      if (method === 'POST' && path === '/connection/pairing-code') {
        const input = parseJson(body);
        const phoneNumber = requireString(input.phoneNumber, 'phoneNumber');
        try {
          jsonResponse(response, 200, await connection.requestPairingCode(phoneNumber));
        } catch (error) {
          throw new HttpError(409, errorMessage(error));
        }
        return;
      }

      if (method === 'POST' && path === '/connection/restart') {
        const input = parseJson(body);
        jsonResponse(response, 200, await connection.restart({ clearSession: input.clearSession === true }));
        return;
      }

      if (method === 'POST' && path === '/campaigns/start') {
        const input = parseJson(body);
        const campaignId = requireString(input.campaignId, 'campaignId');
        const state = await runner.start(campaignId);
        jsonResponse(response, 202, { accepted: true, campaign: state });
        return;
      }

      if (method === 'POST' && path === '/groups/join') {
        const input = parseJson(body);
        requireString(input.inviteUrl, 'inviteUrl');
        if (!connection.isConnected()) throw new HttpError(503, 'WhatsApp is not connected.');
        try {
          const group = await connection.joinGroup(input.inviteUrl);
          jsonResponse(response, 200, group);
        } catch (error) {
          throw new HttpError(409, errorMessage(error));
        }
        return;
      }

      const campaignRoute = path.match(/^\/campaigns\/([^/]+)\/(start|pause|resume|cancel|status)$/);
      if (campaignRoute) {
        const campaignId = decodeURIComponent(campaignRoute[1]);
        const action = campaignRoute[2];
        if (action === 'status' && method === 'GET') {
          const state = runner.status(campaignId);
          if (!state) throw new HttpError(404, 'Campaign is not loaded in the Ad Service.');
          jsonResponse(response, 200, { campaign: state });
          return;
        }
        if (method === 'POST' && action !== 'status') {
          if (action === 'start') {
            jsonResponse(response, 202, { accepted: true, campaign: await runner.start(campaignId) });
            return;
          }
          if (action === 'pause') {
            const state = runner.pause(campaignId);
            jsonResponse(response, 202, { accepted: true, campaign: state || { campaignId, status: 'paused' } });
            return;
          }
          if (action === 'resume') {
            let state = runner.resume(campaignId);
            if (!state) state = await runner.start(campaignId);
            jsonResponse(response, 202, { accepted: true, campaign: state });
            return;
          }
          if (action === 'cancel') {
            const state = runner.cancel(campaignId);
            jsonResponse(response, 202, { accepted: true, campaign: state || { campaignId, status: 'cancelled' } });
            return;
          }
        }
      }

      throw new HttpError(404, 'Route not found.');
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof HttpError ? error.message : 'Ad Service request failed.';
      if (status >= 500) logger.error({ method, path, error: errorMessage(error) }, 'API request failed');
      else logger.warn({ method, path, status, error: message }, 'API request rejected');
      if (!response.headersSent) jsonResponse(response, status, { error: message });
    } finally {
      logger.debug({ method, path, status: response.statusCode, durationMs: Date.now() - started }, 'API request');
    }
  });
}
