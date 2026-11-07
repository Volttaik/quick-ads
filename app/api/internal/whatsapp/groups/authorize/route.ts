import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { authorizeGroup } from '@/lib/db/audience';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  whatsappGroupId: z.string().min(5).max(120),
  authorized: z.boolean().optional(),
  allowsPromotions: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, 'A valid group id is required.');
    return json({ group: await authorizeGroup(parsed.data.whatsappGroupId, parsed.data) });
  } catch (error) {
    return errorResponse(error);
  }
}
