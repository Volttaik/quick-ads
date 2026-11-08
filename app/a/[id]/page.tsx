import { notFound, permanentRedirect } from 'next/navigation';
import { advertisementPath } from '@/lib/identity';
import { getPublicAdvertisement } from '@/lib/db/public-ads';

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ id: string }> };

/** Legacy /a/<uuid> links keep working and move to the canonical URL. */
export default async function LegacyPublicAdvertisementPage({ params }: PageProps) {
  const { id } = await params;
  const ad = await getPublicAdvertisement(id);
  if (!ad) notFound();
  permanentRedirect(advertisementPath(ad.username, ad.slug));
}
