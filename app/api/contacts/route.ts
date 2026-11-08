import { type NextRequest } from 'next/server';
import { ApiError, errorResponse, json } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { contactCounts } from '@/lib/db/contacts';
import { listPersonalContacts, personalContactStats } from '@/lib/db/personal-contacts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The signed-in advertiser's own contact list plus the aggregate size of the
 * shared network. Numbers from the shared network are never returned here.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view your contacts.');
    const params = request.nextUrl.searchParams;
    const [personal, stats, network] = await Promise.all([
      listPersonalContacts(user.id, {
        search: params.get('q') || '',
        page: Number(params.get('page')) || 1,
        pageSize: Number(params.get('pageSize')) || 25,
      }),
      personalContactStats(user.id),
      contactCounts(),
    ]);
    return json({
      personal: { ...personal, ...stats },
      network: { reach: network.eligible, total: network.total },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
