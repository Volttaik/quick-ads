import 'server-only';

import { one, run } from '@/lib/db/client';
import { advertisementSlug, usernameBase } from '@/lib/identity';

/** Chooses a stable username. Existing usernames are never changed here. */
export async function allocateUsername(business: string, name: string) {
  for (let attempt = 1; attempt <= 40; attempt += 1) {
    const candidate = usernameBase(business, name, attempt);
    const taken = await one<{ id: string }>('SELECT id FROM users WHERE username = ? COLLATE NOCASE', [candidate]);
    if (!taken) return candidate;
  }
  return `${usernameBase(business, name)}-${crypto.randomUUID().slice(0, 6)}`;
}

/** Slugs are unique per advertiser, which is enough under /@username/ad/slug. */
export async function allocateAdvertisementSlug(ownerId: string, title: string) {
  for (let attempt = 1; attempt <= 60; attempt += 1) {
    const candidate = advertisementSlug(title, attempt);
    const taken = await one<{ id: string }>(
      'SELECT id FROM advertisements WHERE owner_id = ? AND slug = ? COLLATE NOCASE',
      [ownerId, candidate],
    );
    if (!taken) return candidate;
  }
  return `${advertisementSlug(title, 1)}-${crypto.randomUUID().slice(0, 6)}`;
}

/** Marks a presigned upload as claimed by a saved advertisement. */
export async function markUploadsUsed(ownerId: string, keys: string[]) {
  if (!keys.length) return;
  await Promise.all(
    keys.map((key) =>
      run('UPDATE media_upload_intents SET used_at = COALESCE(used_at, ?) WHERE owner_id = ? AND object_key = ?', [
        new Date().toISOString(),
        ownerId,
        key,
      ]).catch(() => undefined),
    ),
  );
}
