import { type NextRequest } from 'next/server';
import { ApiError, errorResponse, json } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { getCampaign } from '@/lib/db/campaigns';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view this campaign.');
    const { id } = await context.params;
    return json({ campaign: await getCampaign(user.id, id) });
  } catch (error) {
    return errorResponse(error);
  }
}
