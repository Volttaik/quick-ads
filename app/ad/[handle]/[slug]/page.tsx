import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  PublicAdvertisementView,
  publicAdvertisementMetadata,
} from '@/components/PublicAdvertisementView';
import { getPublicAdvertisementByPath } from '@/lib/db/public-ads';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ handle: string; slug: string }>;
  searchParams: Promise<{ src?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { handle, slug } = await params;
  const ad = await getPublicAdvertisementByPath(handle, slug).catch(() => null);
  return publicAdvertisementMetadata(ad);
}

/**
 * Clean public advertisement page: /@advertiser/ad/advertisement-slug
 *
 * No authentication is required. The advertiser handle and the per-advertiser
 * slug identify the advertisement without exposing a database id. The shareable
 * "@" address is rewritten to this internal route (see next.config.ts), which
 * receives the handle without its leading "@".
 */
export default async function PublicAdvertisementPage({ params, searchParams }: PageProps) {
  const { handle, slug } = await params;
  const { src } = await searchParams;
  const ad = await getPublicAdvertisementByPath(handle, slug);
  if (!ad) notFound();

  return <PublicAdvertisementView ad={ad} src={src} />;
}
