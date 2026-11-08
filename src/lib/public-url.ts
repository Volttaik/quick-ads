import 'server-only';

import { advertisementPath } from '@/lib/identity';

/**
 * Public application URL. Every advertisement link uses APP_URL so an SMS sent
 * from a preview, a worker or a webhook points at the same public site.
 */
export function appBaseUrl() {
  return (process.env.APP_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
}

/** Canonical public advertisement page, optionally including the app origin. */
export function advertisementPublicUrl(
  username: string | null | undefined,
  slug: string | null | undefined,
) {
  return `${appBaseUrl()}${advertisementPath(username, slug)}`;
}
