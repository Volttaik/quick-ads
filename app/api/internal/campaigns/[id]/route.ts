import { type NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/api';
import { campaignForService } from '@/lib/db/campaigns';
import { verifyInternalRequest } from '@/lib/security/hmac';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    verifyInternalRequest(request, '');
    const { id } = await context.params;
    return json(await campaignForService(id));
  } catch (error) {
    return errorResponse(error);
  }
}
