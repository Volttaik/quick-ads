import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApiError } from '@/lib/api';

const DEFAULT_API_BASE = 'https://api.paystack.co';

export function paystackSecret() {
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secret) {
    throw new ApiError(
      503,
      'Payments are not configured yet. Set PAYSTACK_SECRET_KEY on the server.',
    );
  }
  return secret;
}

export function paymentsConfigured() {
  return Boolean(process.env.PAYSTACK_SECRET_KEY?.trim());
}

function apiBase() {
  return (process.env.PAYSTACK_API_BASE?.trim() || DEFAULT_API_BASE).replace(/\/$/, '');
}

type PaystackResponse<T> = {
  status: boolean;
  message?: string;
  data?: T;
};

async function paystack<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBase()}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${paystackSecret()}`,
        'content-type': 'application/json',
        ...init.headers,
      },
      signal: AbortSignal.timeout(20_000),
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(502, 'Could not reach Paystack. Please try again.');
  }

  const body = (await response.json().catch(() => ({}))) as PaystackResponse<T>;
  if (!response.ok || !body.status || !body.data) {
    throw new ApiError(
      502,
      body.message || 'Paystack could not complete that request. Please try again.',
    );
  }
  return body.data;
}

export type PaystackTransaction = {
  id?: number;
  reference: string;
  status: string;
  amount: number;
  currency: string;
  channel?: string;
  paid_at?: string;
  metadata?: unknown;
  customer?: { email?: string };
};

export async function initializeTransaction(input: {
  email: string;
  amountKobo: number;
  currency: string;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, unknown>;
}) {
  return paystack<{
    authorization_url: string;
    access_code: string;
    reference: string;
  }>('/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify({
      email: input.email,
      amount: input.amountKobo,
      currency: input.currency,
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: input.metadata,
    }),
  });
}

export async function verifyTransaction(reference: string) {
  // The reference is ours but is still escaped before it becomes a path.
  return paystack<PaystackTransaction>(
    `/transaction/verify/${encodeURIComponent(reference)}`,
    { method: 'GET' },
  );
}

/**
 * Paystack signs the raw webhook body with the account secret key. The raw
 * text must be used exactly as received; re-serialising JSON breaks this.
 */
export function verifyWebhookSignature(rawBody: string, signature: string | null) {
  if (!signature) return false;
  const expected = createHmac('sha512', paystackSecret()).update(rawBody).digest();
  const received = Buffer.from(signature, 'hex');
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function metadataOrderId(metadata: unknown) {
  if (!metadata) return '';
  let value = metadata;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return '';
    }
  }
  if (typeof value !== 'object') return '';
  const orderId = (value as { orderId?: unknown }).orderId;
  return typeof orderId === 'string' ? orderId : '';
}
