import 'server-only';

/**
 * Public application URL. Every advertisement link uses APP_URL so an SMS sent
 * from a preview, a worker or a webhook points at the same public site.
 */
export function appBaseUrl() {
  return (process.env.APP_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
}

/** The public advertisement page included in every campaign SMS. */
export function advertisementPublicUrl(advertisementId: string) {
  return `${appBaseUrl()}/a/${encodeURIComponent(advertisementId)}`;
}
