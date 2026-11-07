import { type NextRequest } from 'next/server';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { deleteAdvertisement, getAd, updateAdvertisement } from '@/lib/db/ads';
import { adUpdateSchema } from '@/lib/validation/ads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view this advertisement.');
    const { id } = await context.params;
    return json({ ad: await getAd(user.id, id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to update this advertisement.');
    const { id } = await context.params;
    const input = await parseBody(request, adUpdateSchema);
    const ad = await updateAdvertisement(user.id, id, input);
    return json({ ad });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to delete this advertisement.');
    const { id } = await context.params;
    return json(await deleteAdvertisement(user.id, id));
  } catch (error) {
    return errorResponse(error);
  }
}
