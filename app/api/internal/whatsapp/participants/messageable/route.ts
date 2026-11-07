import { type NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { listMessageableParticipants } from '@/lib/db/participants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Private-advertising recipients: active group participants with a known phone
 * number who have not replied STOP. Opt-in is not required for this list; the
 * STOP check is enforced here and again by the eligibility gate.
 *
 * This route is HMAC-protected for the WhatsApp service. Raw numbers are never
 * returned by the owner-facing participant endpoint.
 */
export async function GET(request: NextRequest) {
  try {
    verifyInternalRequest(request, '');
    const limit = Number(request.nextUrl.searchParams.get('limit')) || 5000;
    return json({ recipients: await listMessageableParticipants(limit) });
  } catch (error) {
    return errorResponse(error);
  }
}
