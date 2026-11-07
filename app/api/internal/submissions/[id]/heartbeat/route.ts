import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { heartbeatSubmission } from '@/lib/db/submissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };
const schema = z.object({ workerId: z.string().trim().min(1).max(120) });

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, 'workerId is required.');
    const { id } = await context.params;
    return json(await heartbeatSubmission(id, parsed.data.workerId));
  } catch (error) {
    return errorResponse(error);
  }
}
