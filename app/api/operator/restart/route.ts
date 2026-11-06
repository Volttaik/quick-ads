import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, clientKey, errorResponse, json, parseBody, rateLimit } from '@/lib/api';
import { requireOperator } from '@/lib/auth/operator';
import { restartServiceConnection, serviceIsConfigured } from '@/lib/ad-service/client';

export const runtime = 'nodejs';

const schema = z.object({ clearSession: z.boolean().optional() });

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await requireOperator();
    rateLimit(clientKey(request, `operator-restart:${user.id}`), 10, 10 * 60 * 1000);
    if (!serviceIsConfigured()) throw new ApiError(503, 'The Ad Service is not configured.');
    const { clearSession } = await parseBody(request, schema);
    return json({ connection: await restartServiceConnection(clearSession === true) });
  } catch (error) {
    return errorResponse(error);
  }
}
