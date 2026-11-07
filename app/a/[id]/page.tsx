import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, MapPin, MessageCircle, Phone, Globe, Instagram, Facebook, ExternalLink } from 'lucide-react';
import Logo from '@/components/Logo';
import { getPublicAdvertisement, recordAdvertisementView } from '@/lib/db/public-ads';
import { visitorFingerprint } from '@/lib/tracking';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ src?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const ad = await getPublicAdvertisement(id).catch(() => null);
  if (!ad) return { title: 'Advertisement not found — Quick Ads' };
  return {
    title: `${ad.title} — ${ad.businessName}`,
    description: ad.description.slice(0, 160),
    openGraph: {
      title: ad.title,
      description: ad.description.slice(0, 160),
      images: ad.imageUrl ? [{ url: ad.imageUrl }] : undefined,
    },
  };
}

export default async function PublicAdvertisementPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const { src } = await searchParams;
  const ad = await getPublicAdvertisement(id);
  if (!ad) notFound();

  // Best-effort view counting. The page must render even if analytics is down.
  try {
    const requestHeaders = await headers();
    const forwarded = requestHeaders.get('x-forwarded-for');
    const ip = forwarded?.split(',')[0]?.trim() || requestHeaders.get('x-real-ip') || 'unknown';
    const userAgent = requestHeaders.get('user-agent') || '';
    const day = new Date().toISOString().slice(0, 10);
    await recordAdvertisementView({
      advertisementId: ad.id,
      visitorHash: visitorFingerprint(ad.id, ip, userAgent, day),
      source: src || 'link',
    });
  } catch {
    // Ignore analytics failures.
  }

  const contactHref = (to: string) => `/api/ads/${ad.id}/click?to=${to}`;
  const socials = [
    ['instagram', 'Instagram', ad.instagramUrl, Instagram],
    ['facebook', 'Facebook', ad.facebookUrl, Facebook],
    ['other', 'More', ad.otherSocialUrl, ExternalLink],
  ] as const;

  return (
    <div className="min-h-screen bg-gradient-to-b from-orange-50/70 to-background">
      <header className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4">
        <Logo to="/" />
        <Link href="/register" className="text-sm font-medium text-primary">Advertise on Quick Ads</Link>
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-16">
        <Link href="/" className="mb-4 inline-flex items-center gap-1.5 text-sm text-default-500 hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back
        </Link>

        <article className="overflow-hidden rounded-large border border-default-200 bg-background shadow-sm">
          {ad.imageUrl ? (
            <div className="relative bg-default-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={ad.imageUrl}
                alt={ad.imageAlt}
                className="max-h-[520px] w-full object-contain"
                loading="eager"
                fetchPriority="high"
              />
            </div>
          ) : (
            <div className="flex h-40 items-center justify-center bg-gradient-to-br from-orange-100 to-orange-50 text-primary">
              <span className="text-sm font-medium">Quick Ads</span>
            </div>
          )}

          <div className="flex flex-col gap-4 p-5 sm:p-7">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-primary">
                {ad.category}
              </span>
              {ad.websiteUrl && (
                <span className="text-[11px] text-default-500">Advertisement</span>
              )}
            </div>

            <div>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
                <MapPin className="h-4 w-4" /> {ad.businessName}
              </p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{ad.title}</h1>
            </div>

            <p className="whitespace-pre-line text-[15px] leading-relaxed text-default-600">{ad.description}</p>

            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {ad.contactPhone && (
                <a
                  href={contactHref('call')}
                  className="flex min-h-11 items-center justify-center gap-2 rounded-medium bg-primary px-4 py-2.5 text-sm font-medium text-white hover:opacity-90"
                >
                  <Phone className="h-4 w-4" /> Call now
                </a>
              )}
              {ad.contactPhone && (
                <a
                  href={contactHref('whatsapp')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center justify-center gap-2 rounded-medium border border-default-200 bg-background px-4 py-2.5 text-sm font-medium hover:border-primary"
                >
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
              )}
              {ad.websiteUrl && (
                <a
                  href={contactHref('website')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center justify-center gap-2 rounded-medium border border-default-200 bg-background px-4 py-2.5 text-sm font-medium hover:border-primary"
                >
                  <Globe className="h-4 w-4" /> Visit website
                </a>
              )}
            </div>

            {socials.some(([, , url]) => Boolean(url)) && (
              <div className="flex flex-wrap gap-2 border-t border-default-100 pt-3">
                {socials.map(([key, label, url, Icon]) =>
                  url ? (
                    <a
                      key={key}
                      href={contactHref(key)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm text-default-500 hover:text-primary"
                    >
                      <Icon className="h-4 w-4" /> {label}
                    </a>
                  ) : null,
                )}
              </div>
            )}
          </div>
        </article>

        <p className="mt-5 text-center text-xs text-default-400">
          Advertisement by {ad.businessName} · Distributed by Quick Ads across Nigeria
        </p>
      </main>
    </div>
  );
}
