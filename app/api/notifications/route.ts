import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { listNotifications, markAllNotifications, markNotification } from '@/lib/db/notifications';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ id: z.string().min(1).optional() });

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view notifications.');
    return json({ notifications: await listNotifications(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to update notifications.');
    const input = await parseBody(request, schema);
    if (input.id) await markNotification(user.id, input.id);
    else await markAllNotifications(user.id);
    return json({ notifications: await listNotifications(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}
