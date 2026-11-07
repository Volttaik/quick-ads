import { type NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { requeueSubmission } from '@/lib/db/submissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const { id } = await context.params;
    return json(await requeueSubmission(id));
  } catch (error) {
    return errorResponse(error);
  }
}
