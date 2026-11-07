import { type NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { listGroups } from '@/lib/db/audience';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    verifyInternalRequest(request, '');
    const authorizedOnly = request.nextUrl.searchParams.get('authorized') === '1';
    return json({ groups: await listGroups(authorizedOnly) });
  } catch (error) {
    return errorResponse(error);
  }
}
