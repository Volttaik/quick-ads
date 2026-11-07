import { type NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { submissionStats } from '@/lib/db/submissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    verifyInternalRequest(request, '');
    return json(await submissionStats());
  } catch (error) {
    return errorResponse(error);
  }
}
