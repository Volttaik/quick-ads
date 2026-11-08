import { type NextRequest } from 'next/server';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { createAdvertisement, listAds, listPublicAds } from '@/lib/db/ads';
import { requireDeliverablePhone } from '@/lib/db/launch-guard';
import { adInputSchema } from '@/lib/validation/ads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view advertisements.');
    const explore = request.nextUrl.searchParams.get('explore') === '1';
    return json({ ads: explore ? await listPublicAds() : await listAds(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to create an advertisement.');
    const input = await parseBody(request, adInputSchema);
    if (!input.contactPhone) throw new ApiError(422, 'Enter the phone number interested customers should use.');
    // Drafts stay allowed; launching needs a number the preview can reach.
    if (!input.draft) await requireDeliverablePhone(user.id);

    const ad = await createAdvertisement(user.id, {
      ...input,
      businessName: input.businessName || user.business || user.name,
    });
    return json({ ad }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
