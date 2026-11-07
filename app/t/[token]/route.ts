import { NextResponse, type NextRequest } from 'next/server';
import {
  getClickTarget,
  recipientReceivedAdvertisement,
  recordCampaignClick,
} from '@/lib/db/clicks';
import { verifyTrackingToken, visitorFingerprint } from '@/lib/tracking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ token: string }> };

function destinationUrl(websiteUrl: string, contactPhone: string) {
  const website = String(websiteUrl || '').trim();
  if (website) {
    const candidate = /^https?:\/\//i.test(website) ? website : `https://${website}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.toString();
    } catch {
      // Fall through to the advertiser's phone link.
    }
  }
  const phone = String(contactPhone || '').replace(/\D/g, '');
  return phone ? `tel:+${phone.replace(/^0/, '234')}` : '';
}

function notFound() {
  return new NextResponse('This advertisement link is no longer available.', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  const advertisementId = verifyTrackingToken(token);
  if (!advertisementId) return notFound();

  const target = await getClickTarget(advertisementId);
  if (!target) return notFound();
  const destination = destinationUrl(target.website_url, target.contact_phone);
  if (!destination) return notFound();

  const forwarded = request.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown';
  const userAgent = request.headers.get('user-agent') || '';
  const day = new Date().toISOString().slice(0, 10);
  const visitorHash = visitorFingerprint(advertisementId, ip, userAgent, day);
  const requestedRecipient = request.nextUrl.searchParams.get('rid') || '';
  const recipientId = requestedRecipient
    ? (await recipientReceivedAdvertisement(advertisementId, requestedRecipient).catch(() => false))
      ? requestedRecipient
      : undefined
    : undefined;

  // A click is only counted after the destination is verified. Recording is
  // best-effort: analytics trouble must never block the advertiser's link.
  await recordCampaignClick({
    advertisementId,
    trackingId: token.slice(0, 120),
    visitorHash,
    destination,
    recipientId,
  }).catch(() => undefined);

  return NextResponse.redirect(destination, 302);
}
