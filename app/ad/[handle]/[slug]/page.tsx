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
 * Clean public advertisement page: /ad/advertiser/advertisement-slug
 *
 * No authentication is required. The advertiser handle and the per-advertiser
 * slug identify the advertisement without exposing a database id. Links sent
 * in SMS use this path because it contains no "@" for a network to mangle;
 * the older /@handle/ad/slug address is rewritten here by next.config.ts.
 */
export default async function PublicAdvertisementPage({ params, searchParams }: PageProps) {
  const { handle, slug } = await params;
  const { src } = await searchParams;
  const ad = await getPublicAdvertisementByPath(handle, slug);
  if (!ad) notFound();

  return <PublicAdvertisementView ad={ad} src={src} />;
}
