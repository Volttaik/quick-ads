import { ApiError, errorResponse, json } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { getConnectionStatus } from '@/lib/ad-service/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view the Ad Service.');
    return json({ connection: await getConnectionStatus() });
  } catch (error) {
    return errorResponse(error);
  }
}
