import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';

function trackingSecret() {
  return (
    process.env.QUICK_ADS_TRACKING_SECRET?.trim() ||
    process.env.WHATSAPP_SERVICE_SECRET?.trim() ||
    'quick-ads-local-tracking'
  );
}

function signature(advertisementId: string) {
  return createHmac('sha256', trackingSecret())
    .update(`click.${advertisementId}`)
    .digest('base64url')
    .slice(0, 40);
}

/** A signed, campaign-specific click token. It contains no recipient data. */
export function trackingToken(advertisementId: string) {
  if (!advertisementId) return '';
  return `${advertisementId}.${signature(advertisementId)}`;
}

export function verifyTrackingToken(token: string) {
  const raw = String(token || '');
  const separator = raw.lastIndexOf('.');
  if (separator <= 0) return null;
  const advertisementId = raw.slice(0, separator);
  const received = raw.slice(separator + 1);
  if (!/^[0-9a-f-]{20,60}$/i.test(advertisementId) || !received) return null;
  const expected = Buffer.from(signature(advertisementId), 'utf8');
  const actual = Buffer.from(received, 'utf8');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return advertisementId;
}

export function publicTrackingUrl(advertisementId: string, appUrl?: string) {
  const base = (appUrl || process.env.APP_URL?.trim() || 'http://localhost:3000').replace(/\/$/, '');
  return `${base}/t/${trackingToken(advertisementId)}`;
}

/** A daily visitor fingerprint; the raw IP address is never persisted. */
export function visitorFingerprint(advertisementId: string, ip: string, userAgent: string, day: string) {
  return createHmac('sha256', trackingSecret())
    .update(`${advertisementId}.${day}.${ip}.${userAgent}`)
    .digest('hex')
    .slice(0, 40);
}
