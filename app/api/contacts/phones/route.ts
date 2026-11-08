import { ApiError, errorResponse, json } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { all } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Normalised numbers already in the signed-in advertiser's list, used only to
 * flag duplicates in the import review. It returns nothing for anyone else.
 */
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view your contacts.');
    const rows = await all<{ phone: string }>(
      'SELECT phone FROM advertiser_contacts WHERE owner_id = ? LIMIT 20000',
      [user.id],
    );
    return json({ phones: rows.map((row) => row.phone) });
  } catch (error) {
    return errorResponse(error);
  }
}
