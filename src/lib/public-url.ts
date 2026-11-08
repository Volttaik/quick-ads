import 'server-only';

/**
 * Public application URL. Every advertisement link uses APP_URL so an SMS sent
 * from a preview, a worker or a webhook points at the same public site.
 */
export function appBaseUrl() {
  return (process.env.APP_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
}

export type AdvertisementLink = {
  id: string;
  username?: string | null;
  slug?: string | null;
};

/**
 * Readable public path: /@advertiser/ad/advertisement-slug
 *
 * The advertiser handle plus a slug per advertisement keeps every link unique
 * and stable. Rows created before handles existed fall back to the legacy
 * /a/<id> path, which redirects to the clean URL on the next visit.
 */
export function publicAdvertisementPath(input: AdvertisementLink) {
  const username = String(input.username || '').trim().toLowerCase();
  const slug = String(input.slug || '').trim();
  if (/^[a-z0-9-]{1,30}$/.test(username) && /^[a-z0-9-]{1,80}$/.test(slug)) {
    return `/@${username}/ad/${slug}`;
  }
  return `/a/${encodeURIComponent(input.id)}`;
}

/** Full, shareable advertisement URL used in SMS copy and public pages. */
export function publicAdvertisementUrl(input: AdvertisementLink) {
  return `${appBaseUrl()}${publicAdvertisementPath(input)}`;
}
