import { errorResponse, json } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return json({ user: await getSessionUser() });
  } catch (error) {
    return errorResponse(error);
  }
}
