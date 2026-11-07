import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { checkRecipientEligibility } from '@/lib/db/eligibility';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  advertisementId: z.string().min(1).max(80),
  phones: z.array(z.string().min(8).max(20)).max(5000),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, 'A valid advertisement and recipient list are required.');
    return json(await checkRecipientEligibility(parsed.data));
  } catch (error) {
    return errorResponse(error);
  }
}
