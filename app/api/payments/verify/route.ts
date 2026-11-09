import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { serializeOrder, verifyPayment } from '@/lib/db/payments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** The verified payment also submits the campaign's first batch. */
export const maxDuration = 120;

const schema = z.object({ reference: z.string().trim().min(6).max(120) });

/**
 * Verifies a reference with Paystack. The browser may call this after checkout,
 * but distribution is unlocked only by the server-side verification here.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to verify this payment.');

    const { reference } = await parseBody(request, schema);
    const result = await verifyPayment(reference, user.id);
    if (result.status === 'unknown') throw new ApiError(404, 'Payment not found.');

    return json({
      payment: {
        status: result.status,
        reference,
        advertisementId: result.advertisementId,
        message: 'message' in result ? result.message : undefined,
        duplicate: 'duplicate' in result ? result.duplicate : false,
        order: 'order' in result ? serializeOrder(result.order ?? null) : null,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
