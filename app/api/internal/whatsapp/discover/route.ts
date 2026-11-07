import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { discoverAdvertisements } from '@/lib/db/discovery';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  phone: z.string().min(8).max(20),
  categories: z.array(z.string().max(60)).max(12).optional(),
  query: z.string().max(80).optional(),
  limit: z.number().int().min(1).max(3).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, 'A valid discovery request is required.');
    return json(await discoverAdvertisements(parsed.data));
  } catch (error) {
    return errorResponse(error);
  }
}
