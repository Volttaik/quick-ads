import { type NextRequest } from 'next/server';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { listParticipants, participantDetail } from '@/lib/db/participants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Owner directory for discovered group participants. Raw WhatsApp JIDs and
 * LIDs are never returned: phone numbers are masked, and an LID-only person
 * simply reports `phoneAvailable: false`.
 */
export async function GET(request: NextRequest) {
  try {
    verifyInternalRequest(request, '');
    const params = request.nextUrl.searchParams;
    const id = params.get('id') || '';
    if (id) {
      const detail = await participantDetail(id);
      if (!detail) throw new ApiError(404, 'That participant was not found.');
      return json(detail);
    }
    return json(
      await listParticipants({
        q: params.get('q') || '',
        view: params.get('view') || 'all',
        group: params.get('group') || '',
        page: Number(params.get('page')) || 1,
        pageSize: Number(params.get('pageSize')) || 20,
      }),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
