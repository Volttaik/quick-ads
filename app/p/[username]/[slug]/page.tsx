import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ExternalLink,
  Facebook,
  Globe,
  Instagram,
  MapPin,
  MessageCircle,
  Phone,
} from 'lucide-react';
import Logo from '@/components/Logo';
import { PublicMediaGallery } from '@/components/PublicMediaGallery';
import { appBaseUrl } from '@/lib/public-url';
import { advertisementPath } from '@/lib/identity';
import { getPublicAdvertisementBySlug, recordAdvertisementView } from '@/lib/db/public-ads';
import { visitorFingerprint } from '@/lib/tracking';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ username: string; slug: string }>;
  searchParams: Promise<{ src?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { username, slug } = await params;
  const ad = await getPublicAdvertisementBySlug(username, slug).catch(() => null);
  if (!ad) return { title: 'Advertisement not found — Quick Ads' };
  const canonical = `${appBaseUrl()}${advertisementPath(ad.username, ad.slug)}`;
  return {
    title: `${ad.title} — ${ad.businessName}`,
    description: ad.description.slice(0, 160),
    alternates: { canonical },
    openGraph: {
      title: ad.title,
      description: ad.description.slice(0, 160),
      url: canonical,
      type: 'website',
      images: ad.imageUrl ? [{ url: ad.imageUrl, alt: ad.imageAlt }] : undefined,
    },
    twitter: {
      card: ad.imageUrl ? 'summary_large_image' : 'summary',
      title: ad.title,
      description: ad.description.slice(0, 160),
      images: ad.imageUrl ? [ad.imageUrl] : undefined,
    },
  };
}

export default async function PublicAdvertisementPage({ params, searchParams }: PageProps) {
  const { username, slug } = await params;
  const { src } = await searchParams;
  const ad = await getPublicAdvertisementBySlug(username, slug);
  if (!ad) notFound();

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
    // The page must remain available if analytics is unavailable.
  }

  const contactHref = (to: string) => `/api/ads/${ad.id}/click?to=${to}`;
  const socials = [
    ['instagram', 'Instagram', ad.instagramUrl, Instagram],
    ['facebook', 'Facebook', ad.facebookUrl, Facebook],
    ['other', 'More', ad.otherSocialUrl, ExternalLink],
  ] as const;

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#fff7ed_0%,#fffdf9_36%,#ffffff_100%)]">
      <header className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4">
        <Logo to="/" />
        <Link href="/register" className="text-sm font-medium text-primary">
          Advertise on Quick Ads
        </Link>
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-16">
        <Link
          href="/"
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-default-500 hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </Link>

        <article className="overflow-hidden rounded-[1.6rem] border border-orange-100 bg-background shadow-[0_24px_80px_-40px_rgba(234,88,12,0.45)]">
          <PublicMediaGallery media={ad.media} title={ad.title} />

          <div className="flex flex-col gap-5 p-5 sm:p-8">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-primary">
                {ad.category}
              </span>
              <span className="rounded-full border border-default-200 px-2.5 py-1 text-[11px] text-default-500">
                Advertisement
              </span>
            </div>

            <div>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
                <MapPin className="h-4 w-4" /> {ad.businessName}
              </p>
              <p className="mt-0.5 text-xs text-default-400">@{ad.username}</p>
              <h1 className="mt-2 text-[1.75rem] font-semibold leading-tight tracking-tight sm:text-4xl">
                {ad.title}
              </h1>
            </div>

            <p className="whitespace-pre-line text-[15px] leading-relaxed text-default-600">
              {ad.description}
            </p>

            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {ad.contactPhone && (
                <a
                  href={contactHref('call')}
                  className="flex min-h-11 items-center justify-center gap-2 rounded-medium bg-primary px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
                >
                  <Phone className="h-4 w-4" /> Call now
                </a>
              )}
              {ad.contactPhone && (
                <a
                  href={contactHref('whatsapp')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center justify-center gap-2 rounded-medium border border-default-200 bg-background px-4 py-2.5 text-sm font-medium transition-colors hover:border-primary"
                >
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
              )}
              {ad.websiteUrl && (
                <a
                  href={contactHref('website')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center justify-center gap-2 rounded-medium border border-default-200 bg-background px-4 py-2.5 text-sm font-medium transition-colors hover:border-primary"
                >
                  <Globe className="h-4 w-4" /> Visit website
                </a>
              )}
            </div>

            {socials.some(([, , url]) => Boolean(url)) && (
              <div className="flex flex-wrap gap-3 border-t border-default-100 pt-4">
                {socials.map(([key, label, url, Icon]) =>
                  url ? (
                    <a
                      key={key}
                      href={contactHref(key)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm text-default-500 transition-colors hover:text-primary"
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
