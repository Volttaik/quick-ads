import { type NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { getRecipientIntelligence } from '@/lib/db/intelligence';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    verifyInternalRequest(request, '');
    return json(await getRecipientIntelligence());
  } catch (error) {
    return errorResponse(error);
  }
}
