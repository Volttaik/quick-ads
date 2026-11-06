import { ApiError, errorResponse, json } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { listReviews } from '@/lib/db/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view reviews.');
    return json({ reviews: await listReviews(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}
