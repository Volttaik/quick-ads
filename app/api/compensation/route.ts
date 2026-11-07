import { type NextRequest } from 'next/server';
import { ApiError, assertSameOrigin, errorResponse, json } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { claimFreeAdStanding, getCompensationSummary } from '@/lib/db/compensation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Server-verified compensation state. Eligibility is never decided in the browser. */
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view your compensation status.');
    return json(await getCompensationSummary(user.id));
  } catch (error) {
    return errorResponse(error);
  }
}

/** Claims one Free Ad Standing. The unique order constraint makes this atomic. */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to claim your free advertisement.');
    const result = await claimFreeAdStanding(user.id);
    return json(result, result.alreadyClaimed ? 200 : 201);
  } catch (error) {
    return errorResponse(error);
  }
}
