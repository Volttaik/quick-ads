import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { createCampaign, listCampaigns } from '@/lib/db/campaigns';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  adId: z.string().min(1),
  recipientIds: z.array(z.string().min(1)).max(500).optional().default([]),
  groupIds: z.array(z.string().min(1)).max(100).optional().default([]),
  includeStatus: z.boolean().optional().default(false),
  includeContactCard: z.boolean().optional().default(true),
});

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view campaigns.');
    const withDestinations = request.nextUrl.searchParams.get('details') === '1';
    return json({ campaigns: await listCampaigns(user.id, 100, withDestinations) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to create a campaign.');
    const input = await parseBody(request, schema);
    return json({ campaign: await createCampaign(user.id, input) }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
