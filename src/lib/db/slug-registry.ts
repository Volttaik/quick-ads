import 'server-only';

import { one } from '@/lib/db/client';
import { slugify, usernameSlug } from '@/lib/slugs';

/**
 * Allocates a free public handle. Duplicate business names are common, so a
 * numeric suffix is added instead of failing the sign-up.
 */
export async function uniqueUsername(preferred: string, excludeUserId?: string) {
  const base = usernameSlug(preferred);
  for (let attempt = 1; attempt <= 200; attempt += 1) {
    const candidate = attempt === 1 ? base : `${base.slice(0, 24)}-${attempt}`;
    const row = await one<{ id: string }>(
      'SELECT id FROM users WHERE username = ? COLLATE NOCASE',
      [candidate],
    );
    if (!row || row.id === excludeUserId) return candidate;
  }
  return `${base.slice(0, 18)}-${crypto.randomUUID().slice(0, 6)}`;
}

/**
 * Allocates a free slug for one advertiser. Slugs only have to be unique per
 * advertiser because the handle is part of the public URL.
 */
export async function uniqueAdSlug(ownerId: string, title: string, excludeAdId?: string) {
  const base = slugify(title);
  for (let attempt = 1; attempt <= 200; attempt += 1) {
    const candidate = attempt === 1 ? base : `${base.slice(0, 58)}-${attempt}`;
    const row = await one<{ id: string }>(
      'SELECT id FROM advertisements WHERE owner_id = ? AND slug = ?',
      [ownerId, candidate],
    );
    if (!row || row.id === excludeAdId) return candidate;
  }
  return `${base.slice(0, 50)}-${crypto.randomUUID().slice(0, 6)}`;
}
