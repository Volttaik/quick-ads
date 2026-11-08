/** Readable URL segments used by public advertisement links. */

export function slugify(value: string, fallback = 'advertisement', maxLength = 80) {
  const normalized = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['".,!?():;/\\]+/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return normalized || fallback;
}

export function advertisementSlug(title: string, attempt = 1) {
  const base = slugify(title, 'advertisement', 72);
  return attempt <= 1 ? base : `${base}-${attempt}`;
}

export function usernameBase(business: string, name: string, attempt = 1) {
  const base = slugify(business || name, 'business', 24);
  return attempt <= 1 ? base : `${base}-${attempt}`;
}

/** Public path, kept in one place so metadata and SMS share it. */
export function advertisementPath(username: string | null | undefined, slug: string | null | undefined) {
  // Stored identifiers are already readable. Preserve them rather than
  // re-slugifying, so identifiers created by the historical backfill (which
  // may contain punctuation) keep resolving to the same row.
  const user = String(username || 'business').trim().replace(/\s+/g, '-').replace(/[\\/]/g, '-');
  const adSlug = String(slug || 'advertisement').trim().replace(/\s+/g, '-').replace(/[\\/]/g, '-');
  return `/@${encodeURIComponent(user)}/ad/${encodeURIComponent(adSlug)}`;
}
