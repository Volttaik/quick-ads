import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import {
  cancelCampaign,
  pauseCampaign,
  resumeCampaign,
  startCampaign,
} from '@/lib/db/campaigns';

export const runtime = 'nodejs';

const schema = z.object({ action: z.enum(['start', 'pause', 'resume', 'cancel']) });
type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to control this campaign.');
    const { id } = await context.params;
    const { action } = await parseBody(request, schema);
    if (action === 'start') return json({ campaign: await startCampaign(user.id, id) });
    if (action === 'pause') return json({ campaign: await pauseCampaign(user.id, id) });
    if (action === 'resume') return json({ campaign: await resumeCampaign(user.id, id) });
    return json(await cancelCampaign(user.id, id));
  } catch (error) {
    return errorResponse(error);
  }
}
