import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import {
  ArrowLeft,
  ExternalLink,
  Facebook,
  Globe,
  Instagram,
  MessageCircle,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import Logo from '@/components/Logo';
import { PublicMediaGallery } from '@/components/PublicMediaGallery';
import { recordAdvertisementView, type PublicAdvertisement } from '@/lib/db/public-ads';
import { visitorFingerprint } from '@/lib/tracking';

/** Metadata shared by the clean public URL and the legacy id link. */
export function publicAdvertisementMetadata(ad: PublicAdvertisement | null): Metadata {
  if (!ad) return { title: 'Advertisement not found — Quick Ads' };
  const description = ad.description.replace(/\s+/g, ' ').slice(0, 160);
  const cover = ad.media.find((item) => item.kind === 'image')?.url;
  return {
    title: `${ad.title} — ${ad.businessName}`,
    description,
    openGraph: {
      type: 'article',
      title: `${ad.title} — ${ad.businessName}`,
      description,
      images: cover ? [{ url: cover, alt: ad.title }] : undefined,
    },
    twitter: {
      card: cover ? 'summary_large_image' : 'summary',
      title: `${ad.title} — ${ad.businessName}`,
      description,
      images: cover ? [cover] : undefined,
    },
  };
}

function initials(value: string) {
  const words = value.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'QA';
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

/**
 * Public, logged-out advertisement landing page. It exposes only promotional
 * information: no account details, campaign numbers or internal identifiers.
 * Contact actions go through the tracked redirect route, which keeps raw
 * destinations out of the markup and counts genuine clicks.
 */
export async function PublicAdvertisementView({
  ad,
  src,
}: {
  ad: PublicAdvertisement;
  src?: string;
}) {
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
  const hasActions = Boolean(ad.contactPhone || ad.websiteUrl || socials.some(([, , url]) => url));

  return (
    <div className="min-h-screen bg-[#FBF7F2] pb-24 text-foreground dark:bg-background sm:pb-0">
      <header className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
        <Logo to="/" />
        <Link
          href="/register"
          className="rounded-full border border-default-200 bg-background px-3 py-1.5 text-xs font-semibold text-foreground transition hover:border-primary hover:text-primary"
        >
          Advertise on Quick Ads
        </Link>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 sm:px-6">
        <Link
          href="/"
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-default-500 transition hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Explore
        </Link>

        <article className="overflow-hidden rounded-[26px] border border-black/5 bg-background shadow-[0_24px_70px_-40px_rgba(15,23,42,0.45)]">
          <div className="grid lg:grid-cols-[1.05fr_0.95fr]">
            <div className="bg-gradient-to-br from-orange-50 via-amber-50/70 to-orange-100/50 p-3 sm:p-4">
              <PublicMediaGallery media={ad.media} title={ad.title} />
            </div>

            <div className="flex min-w-0 flex-col gap-5 p-5 sm:p-7">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-orange-400 text-sm font-bold text-white shadow-sm">
                  {initials(ad.businessName)}
                </span>
                <div className="min-w-0">
                  <p className="truncate font-semibold leading-tight">{ad.businessName}</p>
                  {ad.username && <p className="truncate text-xs text-default-500">@{ad.username}</p>}
                </div>
                <span className="ml-auto shrink-0 rounded-full bg-orange-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-primary dark:bg-orange-950/40">
                  {ad.category}
                </span>
              </div>

              <div className="flex flex-col gap-2">
                <h1 className="text-2xl font-semibold leading-tight tracking-tight sm:text-[32px]">
                  {ad.title}
                </h1>
                <p className="whitespace-pre-line text-[15px] leading-relaxed text-default-600">
                  {ad.description}
                </p>
              </div>

              {hasActions && (
                <div className="flex flex-col gap-2">
                  {ad.contactPhone && (
                    <a
                      href={contactHref('call')}
                      className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:opacity-90"
                    >
                      <Phone className="h-4 w-4" /> Call now
                    </a>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {ad.contactPhone && (
                      <a
                        href={contactHref('whatsapp')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-default-200 bg-background px-3 py-2.5 text-sm font-medium transition hover:border-primary hover:text-primary"
                      >
                        <MessageCircle className="h-4 w-4" /> WhatsApp
                      </a>
                    )}
                    {ad.websiteUrl && (
                      <a
                        href={contactHref('website')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-default-200 bg-background px-3 py-2.5 text-sm font-medium transition hover:border-primary hover:text-primary"
                      >
                        <Globe className="h-4 w-4" /> Website
                      </a>
                    )}
                  </div>
                </div>
              )}

              {socials.some(([, , url]) => Boolean(url)) && (
                <div className="flex flex-wrap gap-2 border-t border-default-100 pt-3">
                  {socials.map(([key, label, url, Icon]) =>
                    url ? (
                      <a
                        key={key}
                        href={contactHref(key)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full border border-default-200 px-3 py-1.5 text-xs font-medium text-default-600 transition hover:border-primary hover:text-primary"
                      >
                        <Icon className="h-3.5 w-3.5" /> {label}
                      </a>
                    ) : null,
                  )}
                </div>
              )}

              <p className="mt-auto flex items-start gap-2 rounded-2xl bg-default-50 px-3 py-2.5 text-[11px] leading-relaxed text-default-500">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                This advertisement was placed by {ad.businessName} and delivered by Quick Ads. Contact
                the advertiser directly using the options above.
              </p>
            </div>
          </div>
        </article>

        <footer className="mt-6 flex flex-col items-center gap-1 text-center text-xs text-default-400">
          <p>Advertisement by {ad.businessName} · Distributed by Quick Ads across Nigeria</p>
          <Link href="/" className="font-medium text-primary hover:underline">
            Discover more local offers on Quick Ads
          </Link>
        </footer>
      </main>

      {ad.contactPhone && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-black/5 bg-background/95 px-4 py-3 backdrop-blur sm:hidden">
          <a
            href={contactHref('call')}
            className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-sm font-semibold text-white"
          >
            <Phone className="h-4 w-4" /> Call
          </a>
          <a
            href={contactHref('whatsapp')}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-2xl border border-default-200 px-4 text-sm font-semibold"
          >
            <MessageCircle className="h-4 w-4" /> WhatsApp
          </a>
        </div>
      )}
    </div>
  );
}
