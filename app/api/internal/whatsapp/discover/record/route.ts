import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { recordDiscoverySend } from '@/lib/db/discovery';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  phone: z.string().min(8).max(20),
  advertisementId: z.string().min(1).max(80),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, 'A phone number and advertisement are required.');
    return json(await recordDiscoverySend(parsed.data.phone, parsed.data.advertisementId));
  } catch (error) {
    return errorResponse(error);
  }
}
