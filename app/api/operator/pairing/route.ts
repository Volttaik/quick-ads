import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, clientKey, errorResponse, json, parseBody, rateLimit } from '@/lib/api';
import { requireOperator } from '@/lib/auth/operator';
import { requestServicePairingCode, serviceIsConfigured } from '@/lib/ad-service/client';

export const runtime = 'nodejs';

const schema = z.object({
  phoneNumber: z.string().trim().min(8, 'Enter the number with its country code').max(30),
});

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await requireOperator();
    rateLimit(clientKey(request, `operator-pairing:${user.id}`), 5, 10 * 60 * 1000);
    if (!serviceIsConfigured()) throw new ApiError(503, 'The Ad Service is not configured.');
    const { phoneNumber } = await parseBody(request, schema);
    return json({ connection: await requestServicePairingCode(phoneNumber) });
  } catch (error) {
    return errorResponse(error);
  }
}
