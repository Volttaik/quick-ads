import 'server-only';

/**
 * BulkSMS Nigeria REST API v2 client.
 *
 * Verified against https://www.bulksmsnigeria.com/api :
 *   POST /api/v2/sms              { from, to, body, gateway?, unicode?, callback_url? }
 *                                 Authorization: Bearer <api_token>
 *   GET  /api/v2/balance
 *   GET  /api/v2/delivery-reports?message_id=...
 *   GET  /api/v2/sender-ids
 *
 * Credentials are server-only and never returned to a browser.
 */

export type SmsProviderStatus = 'delivered' | 'pending' | 'failed';

export type SendSmsInput = {
  to: string;
  body: string;
  senderId: string;
  /** Our idempotency key, echoed back on delivery webhooks. */
  reference: string;
  unicode: boolean;
  callbackUrl?: string;
};

export type SendSmsResult = {
  messageId: string;
  /** Provider-reported total cost for this request, in kobo. */
  costKobo: number;
  currency: string;
  pages: number;
  recipients: number;
  gateway: string;
  unicode: boolean;
};

export type DeliveryReport = {
  recipient: string;
  deliveryStatus: string;
  status: SmsProviderStatus;
};

export class SmsProviderError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly retryable: boolean;

  constructor(message: string, options: { code?: string; httpStatus?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = 'SmsProviderError';
    this.code = options.code || 'provider_error';
    this.httpStatus = options.httpStatus || 0;
    this.retryable = options.retryable ?? false;
  }
}

const DEFAULT_BASE_URL = 'https://www.bulksmsnigeria.com/api/v2';
const TIMEOUT_MS = 20_000;

function baseUrl() {
  return (process.env.BULKSMS_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function apiKey() {
  const key = process.env.BULKSMS_API_KEY?.trim();
  if (!key) {
    throw new SmsProviderError('BULKSMS_API_KEY is not configured on the server.', {
      code: 'not_configured',
    });
  }
  return key;
}

/** The approved sender ID. Environment wins; the database setting is a fallback. */
export function bulkSmsSenderId(fallback = '') {
  return (process.env.BULKSMS_SENDER_ID || fallback || '').trim().slice(0, 11);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl()}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (error) {
    // Network errors and timeouts are worth retrying; the caller applies
    // backoff and keeps the message in the queue.
    throw new SmsProviderError(
      error instanceof Error ? error.message : 'Could not reach the SMS provider.',
      { code: 'network_error', retryable: true },
    );
  }

  const raw = await response.text();
  let payload: Record<string, unknown> = {};
  try {
    payload = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    throw new SmsProviderError(`Unexpected provider response (HTTP ${response.status}).`, {
      code: 'invalid_response',
      httpStatus: response.status,
      retryable: response.status >= 500,
    });
  }

  if (!response.ok || payload.status === 'error') {
    const detail = (payload.error || {}) as Record<string, unknown>;
    const code = String(payload.code || detail.code || `http_${response.status}`);
    const message = String(
      detail.message || payload.message || `SMS provider rejected the request (HTTP ${response.status}).`,
    );
    // A duplicate response means the provider already accepted an identical
    // message; retrying it would not create another send.
    const retryable =
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500;
    throw new SmsProviderError(message, {
      code,
      httpStatus: response.status,
      retryable,
    });
  }

  return payload as T;
}

function asNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function classifyDeliveryStatus(value: unknown): SmsProviderStatus {
  const status = String(value ?? '').trim().toLowerCase();
  if (!status) return 'pending';
  if (status === 'delivrd' || status === 'delivered' || status === 'success') return 'delivered';
  // Only an explicit failure counts as failed. The previous rule called every
  // unrecognised status failed, so an intermediate event such as "accepted" or
  // "sent" turned a healthy message into a visible failure. Anything unknown
  // now stays pending until the provider sends a final status.
  if (/undeliv|reject|expir|fail|cancel|blacklist|invalid|blocked/.test(status)) return 'failed';
  return 'pending';
}

export async function sendSms(input: SendSmsInput): Promise<SendSmsResult> {
  const payload = await request<{
    data?: Record<string, unknown>;
  }>('/sms', {
    method: 'POST',
    body: JSON.stringify({
      from: input.senderId,
      to: input.to,
      body: input.body,
      gateway: process.env.BULKSMS_GATEWAY || 'direct-refund',
      unicode: input.unicode,
      customer_reference: input.reference,
      ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
    }),
  });

  const data = payload.data || {};
  const messageId = String(data.message_id || '');
  if (!messageId) {
    throw new SmsProviderError('The SMS provider accepted the request without a message id.', {
      code: 'missing_message_id',
      retryable: true,
    });
  }

  return {
    messageId,
    costKobo: Math.round(asNumber(data.cost) * 100),
    currency: String(data.currency || 'NGN'),
    pages: Math.max(1, Math.trunc(asNumber(data.page_count) || 1)),
    recipients: Math.max(1, Math.trunc(asNumber(data.recipients_count) || 1)),
    gateway: String(data.gateway_used || process.env.BULKSMS_GATEWAY || 'direct-refund'),
    unicode: data.unicode === true,
  };
}

export async function getBalance() {
  const payload = await request<{ balance?: Record<string, unknown> }>('/balance', { method: 'GET' });
  const balance = payload.balance || {};
  return {
    total: asNumber(balance.total_balance),
    universalWallet: asNumber(balance.universal_wallet),
    smsWallet: asNumber(balance.sms_wallet),
    bonus: asNumber(balance.sms_bonus),
    currency: 'NGN',
  };
}

export async function getDeliveryReports(messageId: string) {
  const payload = await request<{ data?: Record<string, unknown> }>(
    `/delivery-reports?message_id=${encodeURIComponent(messageId)}&per_page=1000`,
    { method: 'GET' },
  );
  const data = payload.data || {};
  const reports = Array.isArray(data.reports)
    ? (data.reports as Array<Record<string, unknown>>)
    : [];
  return {
    messageId: String(data.message_id || messageId),
    summary: (data.summary || {}) as Record<string, unknown>,
    reports: reports.map<DeliveryReport>((row) => ({
      recipient: String(row.recipient || ''),
      deliveryStatus: String(row.delivery_status || ''),
      status: classifyDeliveryStatus(row.delivery_status),
    })),
  };
}

export async function getSenderIds() {
  const payload = await request<{ data?: Record<string, unknown> }>('/sender-ids', { method: 'GET' });
  const data = payload.data || {};
  const rows = Array.isArray(data.sender_ids) ? (data.sender_ids as Array<Record<string, unknown>>) : [];
  return rows.map((row) => ({
    senderId: String(row.sender_id || ''),
    status: String(row.status || ''),
    purpose: String(row.purpose || ''),
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : '',
  }));
}

export async function getProviderAccount() {
  const payload = await request<{ data?: Record<string, unknown> }>('/account', { method: 'GET' });
  const data = payload.data || {};
  return {
    userId: String(data.user_id || ''),
    email: String(data.email || ''),
    name: String(data.name || ''),
    accountStatus: String(data.account_status || ''),
    verificationLevel: String(data.verification_level || ''),
    balance: asNumber(data.balance),
    currency: String(data.currency || 'NGN'),
  };
}
