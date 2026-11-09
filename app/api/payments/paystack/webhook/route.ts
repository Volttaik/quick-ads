import { type NextRequest } from 'next/server';
import { ApiError, errorResponse, json } from '@/lib/api';
import { processPaystackEvent } from '@/lib/db/payments';
import { paymentsConfigured, verifyWebhookSignature } from '@/lib/payments/paystack';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** Settlement also submits the campaign's first batch. */
export const maxDuration = 120;

/**
 * Paystack webhook. The event is only a trigger: charge.success is verified
 * with Paystack's transaction API before an order is marked paid. Duplicate
 * deliveries are safe because settlement is idempotent.
 */
export async function POST(request: NextRequest) {
  try {
    if (!paymentsConfigured()) {
      return json({ received: true, skipped: 'payments_not_configured' });
    }

    // Signature verification needs the exact raw body.
    const rawBody = await request.text();
    if (!verifyWebhookSignature(rawBody, request.headers.get('x-paystack-signature'))) {
      throw new ApiError(401, 'Invalid Paystack signature.');
    }

    let event: unknown;
    try {
      event = JSON.parse(rawBody || '{}');
    } catch {
      throw new ApiError(400, 'A valid JSON webhook body is required.');
    }

    const result = await processPaystackEvent(event);
    return json({ received: true, ...result });
  } catch (error) {
    return errorResponse(error);
  }
}
