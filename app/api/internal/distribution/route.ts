import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { recordDistributionEvent } from '@/lib/db/campaigns';
import { verifyInternalRequest } from '@/lib/security/hmac';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  campaignId: z.string().min(1),
  destinationId: z.string().min(1),
  event: z.enum(['processing', 'sent', 'delivered', 'failed', 'skipped']),
  messageId: z.string().max(300).optional(),
  error: z.string().max(2000).optional(),
  permanent: z.boolean().optional(),
  attempts: z.number().int().min(0).max(100).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new ApiError(400, 'Invalid JSON payload.');
    }
    await recordDistributionEvent(schema.parse(body));
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
