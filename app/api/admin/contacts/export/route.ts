import { type NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/api';
import { requireAdmin } from '@/lib/auth/admin';
import { exportAudienceGroups, groupExportSummary } from '@/lib/db/group-export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Owner-only. Without `?format=csv` this returns the export summary; with it,
 * the CSV that creates the phone groups when imported into the BulkSMS
 * dashboard.
 */
export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const format = request.nextUrl.searchParams.get('format');
    if (format !== 'csv') {
      return json({ groups: await groupExportSummary() });
    }
    const { csv, groups, members, summary } = await exportAudienceGroups();
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(csv, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="quick-ads-phone-groups-${stamp}.csv"`,
        'cache-control': 'no-store',
        'x-quick-ads-groups': String(groups),
        'x-quick-ads-members': String(members),
        'x-quick-ads-pending-groups': String(summary.pendingGroups),
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
