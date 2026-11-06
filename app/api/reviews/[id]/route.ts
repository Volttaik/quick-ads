import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { replyToReview } from '@/lib/db/reviews';

export const runtime = 'nodejs';

const schema = z.object({ reply: z.string().trim().min(1, 'Write a reply').max(1000) });
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to reply to reviews.');
    const { id } = await context.params;
    const input = await parseBody(request, schema);
    await replyToReview(user.id, id, input.reply);
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
