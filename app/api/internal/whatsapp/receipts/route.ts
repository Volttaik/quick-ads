import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { applyIntroReceipts } from '@/lib/db/contacts';
import { applyDeliveryReceipts } from '@/lib/db/submissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  receipts: z
    .array(
      z.object({
        messageId: z.string().min(1).max(200),
        status: z.enum(['delivered', 'read']),
      }),
    )
    .max(500),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, 'A valid receipt list is required.');
    // A receipt belongs either to a campaign advertisement or to the
    // first-contact introduction. Both records are updated idempotently.
    const [distribution, intro] = await Promise.all([
      applyDeliveryReceipts(parsed.data.receipts),
      applyIntroReceipts(parsed.data.receipts),
    ]);
    return json({ updated: distribution.updated, introsUpdated: intro.updated });
  } catch (error) {
    return errorResponse(error);
  }
}
