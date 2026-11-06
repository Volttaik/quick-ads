import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { ApiError } from '@/lib/api';

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

export function serviceSecret() {
  const secret = process.env.WHATSAPP_SERVICE_SECRET;
  if (!secret || secret.length < 24) {
    throw new ApiError(503, 'The WhatsApp Ad Service secret is not configured.');
  }
  return secret;
}

export function signatureFor(timestamp: string, method: string, path: string, body: string) {
  return createHmac('sha256', serviceSecret())
    .update(`${timestamp}.${method.toUpperCase()}.${path}.${body}`)
    .digest('hex');
}

export function verifyInternalRequest(request: NextRequest, rawBody: string) {
  const timestamp = request.headers.get('x-quickads-timestamp') || '';
  const received = request.headers.get('x-quickads-signature') || '';
  const timestampMs = Number(timestamp);
  if (!timestamp || !Number.isFinite(timestampMs) || Math.abs(Date.now() - timestampMs) > MAX_CLOCK_SKEW_MS) {
    throw new ApiError(401, 'Expired or missing service timestamp.');
  }

  const expected = signatureFor(timestamp, request.method, request.nextUrl.pathname, rawBody);
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const receivedBuffer = Buffer.from(received, 'utf8');
  if (expectedBuffer.length !== receivedBuffer.length || !timingSafeEqual(expectedBuffer, receivedBuffer)) {
    throw new ApiError(401, 'Invalid service signature.');
  }
}

export async function signedServiceRequest(path: string, init: { method?: string; body?: unknown } = {}) {
  const base = process.env.WHATSAPP_SERVICE_URL?.replace(/\/$/, '');
  if (!base) throw new ApiError(503, 'The WhatsApp Ad Service URL is not configured.');

  const method = (init.method || 'GET').toUpperCase();
  const body = init.body === undefined ? '' : JSON.stringify(init.body);
  const timestamp = Date.now().toString();
  const signature = signatureFor(timestamp, method, path, body);
  return fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-quickads-timestamp': timestamp,
      'x-quickads-signature': signature,
    },
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
    signal: AbortSignal.timeout(15_000),
  });
}
