import 'server-only';

import { one } from '@/lib/db/client';
import { advertisementPublicUrl } from '@/lib/public-url';

/** Canonical public link for internal callers that only know the ad id. */
export async function getAdvertisementPublicLink(advertisementId: string) {
  const row = await one<{ username: string; slug: string }>(
    `SELECT u.username, a.slug
       FROM advertisements a JOIN users u ON u.id = a.owner_id
      WHERE a.id = ?`,
    [advertisementId],
  );
  return advertisementPublicUrl(row?.username, row?.slug || `ad-${advertisementId}`);
}
