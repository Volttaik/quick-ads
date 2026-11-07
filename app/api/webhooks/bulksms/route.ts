import { type NextRequest } from 'next/server';
import { timingSafeEqualText, json } from '@/lib/api';
import { applyDeliveryUpdate } from '@/lib/db/submissions';
import { classifyDeliveryStatus } from '@/lib/sms/bulksms';
import { normalizePhone } from '@/lib/sms/phone';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * BulkSMS Nigeria delivery webhook.
 *
 * The provider does not sign webhooks, so the endpoint is protected by a long
 * random secret in the callback URL (documented provider guidance). Updates can
 * be retried, so this handler is idempotent: sms_delivery_events enforces one
 * row per (message id, recipient, provider status).
 */
export async function POST(request: NextRequest) {
  const expected = process.env.BULKSMS_WEBHOOK_SECRET?.trim();
  if (!expected) return json({ error: 'Webhook secret is not configured.' }, 503);
  const provided = request.nextUrl.searchParams.get('secret') || '';
  if (!timingSafeEqualText(provided, expected)) {
    return json({ error: 'Invalid webhook secret.' }, 403);
  }

  const raw = await request.text();
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(raw || '{}') as Record<string, unknown>;
  } catch {
    return json({ error: 'Invalid JSON payload.' }, 400);
  }
  const data = (payload.data || {}) as Record<string, unknown>;
  const messageId = String(payload.message_id || data.message_id || '');
  const recipient = normalizePhone(payload.recipient || data.recipient);
  const providerStatus = String(payload.delivery_status || data.delivery_status || '');
  if (!messageId || !recipient || !providerStatus) {
    return json({ error: 'message_id, recipient and delivery_status are required.' }, 422);
  }

  const status = classifyDeliveryStatus(providerStatus);
  if (status === 'pending') {
    // Intermediate states do not change the message; return 2xx so the
    // provider does not retry an update it considers final.
    return json({ ok: true, ignored: 'pending' });
  }

  const result = await applyDeliveryUpdate({
    providerMessageId: messageId,
    recipient,
    providerStatus,
    status,
    customerReference: payload.customer_reference ? String(payload.customer_reference) : undefined,
    payload: raw,
  });
  return json({ ok: true, ...result });
}
