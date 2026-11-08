import 'server-only';

import { all, isoNow, newId, one, run } from '@/lib/db/client';
import { publicMediaUrl } from '@/lib/storage/r2';
import { normalizePhone } from '@/lib/sms/phone';

export type PublicAdMedia = {
  id: string;
  kind: 'image' | 'video';
  url: string;
  mimeType: string;
};

export type PublicAdvertisement = {
  id: string;
  slug: string;
  username: string;
  title: string;
  description: string;
  businessName: string;
  category: string;
  contactPhone: string;
  websiteUrl: string;
  instagramUrl: string;
  facebookUrl: string;
  otherSocialUrl: string;
  /** Every creative, in the advertiser's chosen order. */
  media: PublicAdMedia[];
  publishedAt: string | null;
};

type PublicAdRow = {
  id: string;
  title: string;
  description: string;
  business_name: string;
  category: string;
  contact_phone: string;
  website_url: string;
  instagram_url: string;
  facebook_url: string;
  other_social_url: string;
  created_at: string;
  published_at: string | null;
  archived_at: string | null;
  slug: string | null;
  username: string | null;
  order_status: string | null;
  submission_status: string | null;
  account_business: string | null;
  account_name: string | null;
};

/**
 * Public advertisement data for the logged-out landing page. Only campaigns
 * that were paid for or queued are visible; drafts, unpaid orders, deleted
 * advertisements and internal campaign data are never exposed here.
 */
const PUBLIC_AD_SELECT = `
  SELECT a.id, a.title, a.description, a.business_name, a.category,
         a.contact_phone, a.website_url, a.instagram_url, a.facebook_url,
         a.other_social_url, a.created_at, a.published_at, a.archived_at,
         a.slug, u.username,
         o.status AS order_status,
         s.status AS submission_status,
         u.business AS account_business,
         u.name AS account_name
    FROM advertisements a
    JOIN users u ON u.id = a.owner_id
    LEFT JOIN advertisement_orders o ON o.advertisement_id = a.id
    LEFT JOIN advertisement_submissions s ON s.advertisement_id = a.id
`;

async function loadPublicAd(row: PublicAdRow | null): Promise<PublicAdvertisement | null> {
  if (!row || row.archived_at) return null;

  const queued = ['pending', 'processing', 'published'].includes(row.submission_status || '');
  const paid = row.order_status === 'successful';
  if (!paid && !queued) return null;

  const media = await all<{
    id: string;
    kind: string;
    object_key: string;
    mime_type: string;
  }>(
    `SELECT id, kind, object_key, mime_type
       FROM advertisement_media
      WHERE advertisement_id = ?
      ORDER BY sort_order ASC, created_at ASC`,
    [row.id],
  );

  const businessName = (row.business_name || row.account_business || row.account_name || 'Local business').trim();
  return {
    id: row.id,
    slug: row.slug || '',
    username: row.username || '',
    title: row.title,
    description: row.description,
    businessName,
    category: row.category || 'General Products & Services',
    contactPhone: normalizePhone(row.contact_phone) || '',
    websiteUrl: safeWebsite(row.website_url),
    instagramUrl: safeWebsite(row.instagram_url),
    facebookUrl: safeWebsite(row.facebook_url),
    otherSocialUrl: safeWebsite(row.other_social_url),
    media: media.map((item) => ({
      id: item.id,
      kind: item.kind === 'video' ? 'video' : 'image',
      url: publicMediaUrl(item.object_key),
      mimeType: item.mime_type,
    })),
    publishedAt: row.published_at || row.created_at,
  };
}

/** Reads an advertisement by its internal id. Used by the legacy link redirect. */
export async function getPublicAdvertisement(id: string): Promise<PublicAdvertisement | null> {
  if (!/^[0-9a-f-]{20,60}$/i.test(String(id || ''))) return null;
  const row = await one<PublicAdRow>(`${PUBLIC_AD_SELECT} WHERE a.id = ?`, [id]);
  return loadPublicAd(row);
}

/**
 * Reads an advertisement by its readable public path: /@username/ad/slug.
 * The slug is validated before querying so a malformed link is a cheap 404.
 */
export async function getPublicAdvertisementByPath(username: string, slug: string) {
  const handle = String(username || '').trim().toLowerCase();
  const readable = String(slug || '').trim().toLowerCase();
  if (!/^[a-z0-9-]{1,30}$/.test(handle) || !/^[a-z0-9-]{1,80}$/.test(readable)) return null;
  const row = await one<PublicAdRow>(
    `${PUBLIC_AD_SELECT} WHERE u.username = ? AND a.slug = ?`,
    [handle, readable],
  );
  return loadPublicAd(row);
}

function safeWebsite(value: string) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

/** True when the advertisement may be shown to somebody who is not signed in. */
export async function advertisementIsPublic(advertisementId: string) {
  return Boolean(await getPublicAdvertisement(advertisementId));
}

/**
 * Counts one page view per visitor per campaign per UTC day. Tracking is
 * best-effort: an analytics failure must never stop the page rendering.
 */
export async function recordAdvertisementView(input: {
  advertisementId: string;
  visitorHash: string;
  source?: string;
}) {
  const now = isoNow();
  await run(
    `INSERT OR IGNORE INTO advertisement_views
      (id, advertisement_id, visitor_hash, viewed_on, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      input.advertisementId,
      input.visitorHash,
      now.slice(0, 10),
      String(input.source || '').slice(0, 40),
      now,
    ],
  );
}
