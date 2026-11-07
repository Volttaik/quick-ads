import { type NextRequest } from 'next/server';
import { ApiError, errorResponse, json } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { getCampaignReport } from '@/lib/db/report';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view this campaign report.');
    const { id } = await context.params;
    // Recipients are paginated separately from the aggregate queries so
    // opening a report never loads every delivery row at once.
    const page = Number(request.nextUrl.searchParams.get('page')) || 1;
    const pageSize = Number(request.nextUrl.searchParams.get('pageSize')) || 20;
    const report = await getCampaignReport({
      ownerId: user.id,
      advertisementId: id,
      page,
      pageSize,
    });
    return json({ report });
  } catch (error) {
    return errorResponse(error);
  }
}
