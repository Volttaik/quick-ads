import 'server-only';

import { one } from '@/lib/db/client';
import { publicAdvertisementUrl } from '@/lib/public-url';

/**
 * Resolves the clean public link for an advertisement. Callers that only hold
 * an id (pricing snapshots, payment estimates, message previews) use this so
 * SMS copy always contains the same shareable URL as the public page.
 */
export async function advertisementPublicLink(advertisementId: string) {
  const row = await one<{ username: string | null; slug: string | null }>(
    `SELECT u.username, a.slug
       FROM advertisements a
       JOIN users u ON u.id = a.owner_id
      WHERE a.id = ?`,
    [advertisementId],
  );
  return publicAdvertisementUrl({
    id: advertisementId,
    username: row?.username,
    slug: row?.slug,
  });
}
