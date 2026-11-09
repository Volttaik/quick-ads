import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import {
  PublicAdvertisementView,
  publicAdvertisementMetadata,
} from '@/components/PublicAdvertisementView';
import { getPublicAdvertisement } from '@/lib/db/public-ads';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ src?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const ad = await getPublicAdvertisement(id).catch(() => null);
  return publicAdvertisementMetadata(ad);
}

/**
 * Legacy advertisement link (/a/<id>). Every advertisement now has a readable
 * /ad/advertiser/advertisement-slug address, so old shared links permanently
 * redirect there instead of 404ing. Rows without a handle yet still render
 * this page.
 */
export default async function LegacyPublicAdvertisementPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const { src } = await searchParams;
  const ad = await getPublicAdvertisement(id);
  if (!ad) notFound();

  if (ad.username && ad.slug) {
    const query = src ? `?src=${encodeURIComponent(src)}` : '';
    permanentRedirect(`/ad/${ad.username}/${ad.slug}${query}`);
  }

  return <PublicAdvertisementView ad={ad} src={src} />;
}
