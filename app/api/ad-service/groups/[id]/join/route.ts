import { type NextRequest } from 'next/server';
import { ApiError, assertSameOrigin, clientKey, errorResponse, json, rateLimit } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { joinServiceGroup, serviceIsConfigured } from '@/lib/ad-service/client';
import { getGroup, recordGroupJoin } from '@/lib/db/contacts';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to manage groups.');
    rateLimit(clientKey(request, `group-join:${user.id}`), 10, 60 * 60 * 1000);
    if (!serviceIsConfigured()) throw new ApiError(503, 'The Ad Service is not configured.');
    const { id } = await context.params;
    const group = await getGroup(user.id, id);
    const result = await joinServiceGroup(group.inviteUrl);
    return json({
      group: await recordGroupJoin(user.id, id, {
        whatsappGroupId: result.whatsappGroupId,
        name: result.name,
        memberCount: result.memberCount,
        status: result.status,
      }),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
