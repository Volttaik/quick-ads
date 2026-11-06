import 'server-only';

import { ApiError } from '@/lib/api';
import { all, batch, isoNow, newId, one, run, transaction } from '@/lib/db/client';
import type { Ad, AdInput, AdStatus } from '@/lib/types';
import { publicMediaUrl } from '@/lib/storage/r2';

export type AdRow = {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  category: string;
  price: number;
  status: AdStatus;
  cta: string;
  budget: number;
  spent: number;
  audience: string;
  advertiser_name: string;
  contact_phone: string;
  whatsapp_number: string;
  website_url: string;
  group_invite_url: string;
  views: number;
  clicks: number;
  shares: number;
  rating: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  ends_at: string | null;
  archived_at: string | null;
  media_key?: string | null;
  media_type?: 'image' | 'video' | null;
  mime_type?: string | null;
  group_count?: number;
  average_rating?: number | null;
};

const AD_SELECT = `
  SELECT a.*,
    m.object_key AS media_key,
    m.kind AS media_type,
    m.mime_type AS mime_type,
    (SELECT AVG(r.rating) FROM reviews r WHERE r.advertisement_id = a.id) AS average_rating,
    (SELECT COUNT(DISTINCT cd.group_id)
       FROM campaigns c JOIN campaign_destinations cd ON cd.campaign_id = c.id
      WHERE c.advertisement_id = a.id AND cd.group_id IS NOT NULL
        AND cd.status IN ('sent', 'delivered')) AS group_count
  FROM advertisements a
  LEFT JOIN advertisement_media m ON m.id = (
    SELECT id FROM advertisement_media
    WHERE advertisement_id = a.id ORDER BY sort_order ASC LIMIT 1
  )
`;

export function serializeAd(row: AdRow): Ad {
  let audience: string[] = [];
  try {
    const parsed = JSON.parse(row.audience);
    if (Array.isArray(parsed)) audience = parsed.filter((value): value is string => typeof value === 'string');
  } catch {
    audience = [];
  }

  const mediaType = row.media_type || 'image';
  const mediaUrl = row.media_key ? publicMediaUrl(row.media_key) : '';
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    price: Number(row.price) || 0,
    status: row.status,
    thumbnail: mediaUrl || '/ad-placeholder.svg',
    mediaType,
    mediaUrl,
    mediaKey: row.media_key || undefined,
    views: Number(row.views) || 0,
    clicks: Number(row.clicks) || 0,
    shares: Number(row.shares) || 0,
    groups: Number(row.group_count) || 0,
    budget: Number(row.budget) || 0,
    spent: Number(row.spent) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    endsAt: row.ends_at || '',
    rating: Number(row.average_rating ?? row.rating) || 0,
    audience,
    cta: row.cta,
    advertiserName: row.advertiser_name,
    contactPhone: row.contact_phone,
    whatsapp: row.whatsapp_number,
    websiteUrl: row.website_url,
    groupInviteUrl: row.group_invite_url,
  };
}

export async function listAds(ownerId: string) {
  const result = await all<AdRow>(`${AD_SELECT} WHERE a.owner_id = ? ORDER BY a.created_at DESC`, [ownerId]);
  return result.map(serializeAd);
}

export async function listPublicAds() {
  const result = await all<AdRow>(
    `${AD_SELECT} WHERE a.status = 'active' ORDER BY a.views DESC, a.created_at DESC LIMIT 100`,
  );
  return result.map(serializeAd);
}

export async function getAdRow(ownerId: string, id: string) {
  return one<AdRow>(`${AD_SELECT} WHERE a.id = ? AND a.owner_id = ?`, [id, ownerId]);
}

export async function getAd(ownerId: string, id: string) {
  const row = await getAdRow(ownerId, id);
  if (!row) throw new ApiError(404, 'Advertisement not found.');
  return serializeAd(row);
}

export async function getAnyAdRow(id: string) {
  return one<AdRow>(`${AD_SELECT} WHERE a.id = ?`, [id]);
}

function assertMediaKey(ownerId: string, key: string) {
  if (!key.startsWith(`ads/${ownerId}/`) || key.includes('..') || key.length > 400) {
    throw new ApiError(422, 'The uploaded media does not belong to this account.');
  }
}

function endDate(input?: string) {
  if (!input) return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) throw new ApiError(422, 'Enter a valid end date.');
  return parsed.toISOString();
}

export async function createAdvertisement(ownerId: string, input: AdInput) {
  if (input.media) assertMediaKey(ownerId, input.media.key);
  const id = newId();
  const now = isoNow();
  const status = input.status === 'draft' ? 'draft' : 'pending';
  const statements = [
    {
      sql: `INSERT INTO advertisements
        (id, owner_id, title, description, category, price, status, cta, budget, audience,
         advertiser_name, contact_phone, whatsapp_number, website_url, group_invite_url,
         created_at, updated_at, ends_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        ownerId,
        input.title.trim(),
        input.description.trim(),
        input.category,
        Math.round(input.price),
        status,
        input.cta,
        Math.round(input.budget),
        JSON.stringify(input.audience),
        (input.advertiserName || '').trim(),
        (input.contactPhone || '').trim(),
        (input.whatsapp || '').trim(),
        (input.websiteUrl || '').trim(),
        (input.groupInviteUrl || '').trim(),
        now,
        now,
        endDate(input.endsAt),
      ],
    },
  ];
  if (input.media) {
    statements.push({
      sql: `INSERT INTO advertisement_media
        (id, advertisement_id, kind, object_key, mime_type, size_bytes, sort_order, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      args: [newId(), id, input.media.type, input.media.key, input.media.mimeType, input.media.size, now],
    });
  }
  await batch(statements);
  return getAd(ownerId, id);
}

export async function updateAdvertisement(ownerId: string, id: string, input: AdInput) {
  const existing = await getAdRow(ownerId, id);
  if (!existing) throw new ApiError(404, 'Advertisement not found.');
  if (existing.status === 'archived') throw new ApiError(409, 'Archived advertisements cannot be edited.');
  if (input.media) assertMediaKey(ownerId, input.media.key);

  const now = isoNow();
  const statements = [
    {
      sql: `UPDATE advertisements SET
        title = ?, description = ?, category = ?, price = ?, cta = ?, budget = ?, audience = ?,
        advertiser_name = ?, contact_phone = ?, whatsapp_number = ?, website_url = ?,
        group_invite_url = ?, ends_at = ?, updated_at = ?
        WHERE id = ? AND owner_id = ?`,
      args: [
        input.title.trim(),
        input.description.trim(),
        input.category,
        Math.round(input.price),
        input.cta,
        Math.round(input.budget),
        JSON.stringify(input.audience),
        (input.advertiserName || '').trim(),
        (input.contactPhone || '').trim(),
        (input.whatsapp || '').trim(),
        (input.websiteUrl || '').trim(),
        (input.groupInviteUrl || '').trim(),
        endDate(input.endsAt),
        now,
        id,
        ownerId,
      ],
    },
  ];
  if (input.media) {
    statements.push(
      { sql: 'DELETE FROM advertisement_media WHERE advertisement_id = ?', args: [id] },
      {
        sql: `INSERT INTO advertisement_media
          (id, advertisement_id, kind, object_key, mime_type, size_bytes, sort_order, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
        args: [newId(), id, input.media.type, input.media.key, input.media.mimeType, input.media.size, now],
      },
    );
  }
  await batch(statements);
  return getAd(ownerId, id);
}

export async function transitionAd(ownerId: string, id: string, action: string) {
  const ad = await getAdRow(ownerId, id);
  if (!ad) throw new ApiError(404, 'Advertisement not found.');
  const now = isoNow();

  if (action === 'submit') {
    if (ad.status !== 'draft') throw new ApiError(409, 'Only drafts can be submitted for review.');
    await run("UPDATE advertisements SET status = 'pending', updated_at = ? WHERE id = ? AND owner_id = ?", [now, id, ownerId]);
  } else if (action === 'publish') {
    if (!ad.media_key) throw new ApiError(422, 'Upload an image or video before publishing.');
    if (!['draft', 'pending', 'paused'].includes(ad.status)) {
      throw new ApiError(409, 'This advertisement cannot be published from its current state.');
    }
    await run(
      `UPDATE advertisements SET status = 'active', published_at = COALESCE(published_at, ?),
       archived_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?`,
      [now, now, id, ownerId],
    );
  } else if (action === 'pause') {
    if (ad.status !== 'active') throw new ApiError(409, 'Only an active advertisement can be paused.');
    await run("UPDATE advertisements SET status = 'paused', updated_at = ? WHERE id = ? AND owner_id = ?", [now, id, ownerId]);
  } else if (action === 'resume') {
    if (ad.status !== 'paused') throw new ApiError(409, 'Only a paused advertisement can be resumed.');
    await run("UPDATE advertisements SET status = 'active', updated_at = ? WHERE id = ? AND owner_id = ?", [now, id, ownerId]);
  } else if (action === 'archive') {
    const live = await one<{ n: number }>(
      "SELECT COUNT(*) AS n FROM campaigns WHERE advertisement_id = ? AND status IN ('queued', 'running', 'paused')",
      [id],
    );
    if (Number(live?.n) > 0) throw new ApiError(409, 'Pause or cancel active campaigns before archiving this advertisement.');
    await run(
      "UPDATE advertisements SET status = 'archived', archived_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?",
      [now, now, id, ownerId],
    );
  } else {
    throw new ApiError(400, 'Unknown advertisement action.');
  }
  return getAd(ownerId, id);
}

export async function deleteAdvertisement(ownerId: string, id: string) {
  const ad = await getAdRow(ownerId, id);
  if (!ad) throw new ApiError(404, 'Advertisement not found.');
  const live = await one<{ n: number }>(
    "SELECT COUNT(*) AS n FROM campaigns WHERE advertisement_id = ? AND status IN ('queued', 'running', 'paused')",
    [id],
  );
  if (Number(live?.n) > 0) throw new ApiError(409, 'Pause or cancel active campaigns before deleting this advertisement.');
  const campaigns = await one<{ n: number }>('SELECT COUNT(*) AS n FROM campaigns WHERE advertisement_id = ?', [id]);
  if (Number(campaigns?.n) > 0) {
    await run(
      "UPDATE advertisements SET status = 'archived', archived_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?",
      [isoNow(), isoNow(), id, ownerId],
    );
    return { archived: true };
  }
  await transaction(async (tx) => {
    await tx.execute({ sql: 'DELETE FROM advertisement_media WHERE advertisement_id = ?', args: [id] });
    await tx.execute({ sql: 'DELETE FROM reviews WHERE advertisement_id = ?', args: [id] });
    await tx.execute({ sql: 'DELETE FROM advertisements WHERE id = ? AND owner_id = ?', args: [id, ownerId] });
  });
  return { archived: false };
}

export async function advertisementForService(id: string) {
  return one<AdRow>(`${AD_SELECT} WHERE a.id = ?`, [id]);
}
