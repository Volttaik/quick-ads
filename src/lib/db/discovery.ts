import 'server-only';

import { all, isoNow, newId, one, run } from '@/lib/db/client';
import { signedDownloadUrl } from '@/lib/storage/r2';

type DiscoveryRow = {
  id: string;
  title: string;
  description: string;
  category: string;
  contact_phone: string;
  website_url: string;
  instagram_url: string;
  facebook_url: string;
  other_social_url: string;
  media_key: string | null;
  media_type: 'image' | 'video' | null;
  mime_type: string | null;
};

export type DiscoveryAdvertisement = {
  id: string;
  title: string;
  message: string;
  category: string;
  contactPhone: string;
  whatsappNumber: string;
  websiteUrl: string;
  instagramUrl: string;
  facebookUrl: string;
  otherSocialUrl: string;
  media: { url: string; type: 'image' | 'video'; mimeType: string } | null;
};

export async function discoverAdvertisements(input: {
  phone: string;
  categories?: string[];
  query?: string;
  limit?: number;
}) {
  const subscriber = await one<{ phone: string }>(
    `SELECT phone FROM whatsapp_audience
      WHERE phone = ? AND consent_status = 'subscribed' AND approval_status = 'approved'`,
    [input.phone],
  );
  if (!subscriber) {
    return { eligible: false as const, ads: [] as DiscoveryAdvertisement[] };
  }

  const where = [
    "a.status = 'active'",
    'a.archived_at IS NULL',
    'a.paused_at IS NULL',
    `NOT EXISTS (
       SELECT 1 FROM whatsapp_discovery_sends ds
        WHERE ds.phone = ? AND ds.advertisement_id = a.id
     )`,
    `NOT EXISTS (
       SELECT 1 FROM advertisement_distributions d
        WHERE d.advertisement_id = a.id AND d.destination_type = 'recipient'
          AND d.destination_address = ?
          AND d.status IN ('sent', 'delivered', 'read')
     )`,
  ];
  const args: Array<string | number> = [input.phone, input.phone];

  const categories = (input.categories || []).filter(Boolean).slice(0, 12);
  if (categories.length) {
    where.push(`a.category IN (${categories.map(() => '?').join(', ')})`);
    args.push(...categories);
  }
  const query = String(input.query || '').trim().slice(0, 80);
  if (query) {
    // Match any meaningful word rather than requiring the whole sentence. This
    // keeps natural requests such as "houses for rent" or "businesses offering
    // delivery" useful without inventing results.
    const stopWords = new Set(['for', 'the', 'and', 'with', 'offering', 'offers', 'available', 'some', 'any', 'show', 'looking']);
    const tokens = [
      ...new Set(
        query
          .split(/\s+/)
          .map((token) => token.trim())
          .filter((token) => token.length >= 3 && !stopWords.has(token)),
      ),
    ].slice(0, 6);
    if (tokens.length) {
      where.push(
        `(${tokens
          .map(() => '(a.title LIKE ? OR a.description LIKE ? OR a.category LIKE ?)')
          .join(' OR ')})`,
      );
      for (const token of tokens) {
        const like = `%${token}%`;
        args.push(like, like, like);
      }
    }
  }

  const limit = Math.min(Math.max(Math.trunc(input.limit || 3), 1), 3);
  args.push(limit);

  const rows = await all<DiscoveryRow>(
    `SELECT a.id, a.title, a.description, a.category, a.contact_phone,
            a.website_url, a.instagram_url, a.facebook_url, a.other_social_url,
            m.object_key AS media_key, m.kind AS media_type, m.mime_type
       FROM advertisements a
       LEFT JOIN advertisement_media m ON m.id = (
         SELECT id FROM advertisement_media
          WHERE advertisement_id = a.id ORDER BY sort_order ASC LIMIT 1
       )
      WHERE ${where.join(' AND ')}
      ORDER BY COALESCE(a.published_at, a.created_at) DESC
      LIMIT ?`,
    args,
  );

  const ads = await Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      title: row.title,
      message: row.description,
      category: row.category || 'General Products & Services',
      contactPhone: row.contact_phone || '',
      whatsappNumber: row.contact_phone || '',
      websiteUrl: row.website_url || '',
      instagramUrl: row.instagram_url || '',
      facebookUrl: row.facebook_url || '',
      otherSocialUrl: row.other_social_url || '',
      media: row.media_key
        ? {
            url: await signedDownloadUrl(row.media_key),
            type: (row.media_type === 'video' ? 'video' : 'image') as 'image' | 'video',
            mimeType:
              row.mime_type || (row.media_type === 'video' ? 'video/mp4' : 'image/jpeg'),
          }
        : null,
    })),
  );

  return { eligible: true as const, ads };
}

export async function recordDiscoverySend(phone: string, advertisementId: string) {
  const recipient = await one<{ id: string }>(
    'SELECT id FROM whatsapp_audience WHERE phone = ? LIMIT 1',
    [phone],
  );
  await run(
    `INSERT OR IGNORE INTO whatsapp_discovery_sends
      (id, phone, recipient_id, advertisement_id, sent_at)
     VALUES (?, ?, ?, ?, ?)`,
    [newId(), phone, recipient?.id || null, advertisementId, isoNow()],
  );
  return { ok: true };
}
