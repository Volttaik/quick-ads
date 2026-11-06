import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { deleteGroup, updateGroup } from '@/lib/db/contacts';

export const runtime = 'nodejs';

const schema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  isApproved: z.boolean().optional(),
  allowsPromotions: z.boolean().optional(),
});
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to manage groups.');
    const { id } = await context.params;
    return json({ group: await updateGroup(user.id, id, await parseBody(request, schema)) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to manage groups.');
    const { id } = await context.params;
    await deleteGroup(user.id, id);
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
