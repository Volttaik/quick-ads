import { NextResponse, type NextRequest } from 'next/server';
import { getPublicAdvertisement } from '@/lib/db/public-ads';
import { recordCampaignClick } from '@/lib/db/clicks';
import { visitorFingerprint } from '@/lib/tracking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Public contact-link redirect. Counts a genuine click before sending the
 * visitor to the advertiser's phone, WhatsApp or website. No authentication is
 * required because the landing page itself is public.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const ad = await getPublicAdvertisement(id).catch(() => null);
  if (!ad) return new NextResponse('This advertisement is no longer available.', { status: 404 });

  const requested = request.nextUrl.searchParams.get('to') || 'website';
  let destination = '';
  if (requested === 'call' && ad.contactPhone) {
    destination = `tel:+${ad.contactPhone}`;
  } else if (requested === 'whatsapp' && ad.contactPhone) {
    destination = `https://wa.me/${ad.contactPhone}?text=${encodeURIComponent(`I saw your advertisement on Quick Ads: ${ad.title}`)}`;
  } else if (requested === 'website') {
    destination = ad.websiteUrl;
  } else if (requested === 'instagram') {
    destination = ad.instagramUrl;
  } else if (requested === 'facebook') {
    destination = ad.facebookUrl;
  } else if (requested === 'other') {
    destination = ad.otherSocialUrl;
  }

  // External destinations are re-validated here so the redirect can never be
  // turned into an open redirect through stored advertisement data.
  if (!destination || !/^(https:\/\/|http:\/\/|tel:)/i.test(destination)) {
    return new NextResponse('This contact option is not available.', { status: 404 });
  }

  const forwarded = request.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown';
  const userAgent = request.headers.get('user-agent') || '';
  const day = new Date().toISOString().slice(0, 10);
  await recordCampaignClick({
    advertisementId: ad.id,
    trackingId: `landing:${requested}`.slice(0, 120),
    visitorHash: visitorFingerprint(ad.id, ip, userAgent, day),
    destination,
  }).catch(() => undefined);

  return NextResponse.redirect(destination, 302);
}
