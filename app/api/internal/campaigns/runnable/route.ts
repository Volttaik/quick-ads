import { type NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/api';
import { runnableCampaignIds } from '@/lib/db/campaigns';
import { verifyInternalRequest } from '@/lib/security/hmac';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    verifyInternalRequest(request, '');
    return json({ campaignIds: await runnableCampaignIds() });
  } catch (error) {
    return errorResponse(error);
  }
}
