import { type NextRequest } from 'next/server';
import { ApiError, errorResponse, json } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { getOwnerAnalytics } from '@/lib/db/analytics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view analytics.');
    const raw = Number(request.nextUrl.searchParams.get('days'));
    const days = [7, 30, 90].includes(raw) ? raw : 7;
    return json({ analytics: await getOwnerAnalytics(user.id, days) });
  } catch (error) {
    return errorResponse(error);
  }
}
