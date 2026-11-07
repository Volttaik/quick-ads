import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { optInAudience } from '@/lib/db/audience';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  phone: z.string().min(8).max(20),
  whatsappId: z.string().max(120).optional(),
  displayName: z.string().max(120).optional(),
  source: z.string().max(60).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, 'A valid phone number is required.');
    return json(await optInAudience(parsed.data));
  } catch (error) {
    return errorResponse(error);
  }
}
