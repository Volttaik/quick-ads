import { type NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { audienceCounts, listAudience, listSubscribedAudience } from '@/lib/db/audience';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    verifyInternalRequest(request, '');
    if (request.nextUrl.searchParams.get('count') === '1') {
      return json({ counts: await audienceCounts() });
    }
    const status = request.nextUrl.searchParams.get('status') || '';
    if (status === 'subscribed' && !request.nextUrl.searchParams.get('approval')) {
      const limit = Number(request.nextUrl.searchParams.get('limit')) || 1000;
      return json({ recipients: await listSubscribedAudience(limit) });
    }
    const approval = request.nextUrl.searchParams.get('approval') || '';
    return json({ recipients: await listAudience(status, approval) });
  } catch (error) {
    return errorResponse(error);
  }
}
