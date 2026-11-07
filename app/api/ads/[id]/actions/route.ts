import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { transitionAd } from '@/lib/db/ads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ action: z.enum(['submit', 'archive', 'pause', 'resume']) });
type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to update this advertisement.');
    const { id } = await context.params;
    const input = await parseBody(request, schema);
    return json({ ad: await transitionAd(user.id, id, input.action) });
  } catch (error) {
    return errorResponse(error);
  }
}
