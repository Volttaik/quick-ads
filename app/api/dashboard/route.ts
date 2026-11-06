import { ApiError, errorResponse, json } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { getDashboardStats } from '@/lib/db/stats';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view the dashboard.');
    return json({ stats: await getDashboardStats(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}
