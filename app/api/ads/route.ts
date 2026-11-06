import { type NextRequest } from 'next/server';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { createAdvertisement, listAds, listPublicAds } from '@/lib/db/ads';
import { adInputSchema as schema } from '@/lib/validation/ads';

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
    const input = await parseBody(request, schema);
    if (input.groupInviteUrl) {
      const host = new URL(input.groupInviteUrl).hostname;
      if (host !== 'chat.whatsapp.com') throw new ApiError(422, 'Use a chat.whatsapp.com group invitation link.');
    }
    const ad = await createAdvertisement(user.id, {
      ...input,
      advertiserName: input.advertiserName || user.business || user.name,
      contactPhone: input.contactPhone || user.phone,
      whatsapp: input.whatsapp || user.whatsapp,
    });
    return json({ ad }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
