import 'server-only';

import { ApiError } from '@/lib/api';
import { all, batch, isoNow, newId, one, transaction } from '@/lib/db/client';
import type { Ad, AdInput, AdStatus, SubmissionSummary } from '@/lib/types';
import { publicMediaUrl } from '@/lib/storage/r2';
import { parseSummary, submissionInsertStatement } from '@/lib/db/submissions';

export type AdRow = {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  status: string;
  contact_phone: string;
  website_url: string;
  instagram_url: string;
  facebook_url: string;
  other_social_url: string;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  archived_at: string | null;
  media_key?: string | null;
  media_type?: 'image' | 'video' | null;
  mime_type?: string | null;
  submission_status?: string | null;
  submitted_at?: string | null;
  processing_started_at?: string | null;
  completed_at?: string | null;
  submission_error?: string | null;
  distribution_summary?: string | null;
  sent_count?: number | null;
  delivered_count?: number | null;
  read_count?: number | null;
  status_views?: number | null;
  reached_count?: number | null;
};

const AD_SELECT = `
  SELECT a.*,
    m.object_key AS media_key,
    m.kind AS media_type,
    m.mime_type AS mime_type,
    s.status AS submission_status,
    s.submitted_at AS submitted_at,
    s.processing_started_at AS processing_started_at,
    s.completed_at AS completed_at,
    s.last_error AS submission_error,
    s.distribution_summary AS distribution_summary,
    (SELECT COUNT(*) FROM advertisement_distributions d
      WHERE d.advertisement_id = a.id AND d.status IN ('sent', 'delivered', 'read')) AS sent_count,
    (SELECT COUNT(*) FROM advertisement_distributions d
      WHERE d.advertisement_id = a.id AND d.status IN ('delivered', 'read')) AS delivered_count,
    (SELECT COUNT(*) FROM advertisement_distributions d
      WHERE d.advertisement_id = a.id AND d.read_at IS NOT NULL) AS read_count,
    (SELECT COUNT(*) FROM advertisement_distributions d
      WHERE d.advertisement_id = a.id AND d.viewed_at IS NOT NULL) AS status_views,
    (SELECT COUNT(DISTINCT d.destination_address) FROM advertisement_distributions d
      WHERE d.advertisement_id = a.id AND d.destination_type = 'recipient'
        AND d.status IN ('sent', 'delivered', 'read')) AS reached_count
  FROM advertisements a
  LEFT JOIN advertisement_submissions s ON s.advertisement_id = a.id
  LEFT JOIN advertisement_media m ON m.id = (
    SELECT id FROM advertisement_media
    WHERE advertisement_id = a.id ORDER BY sort_order ASC LIMIT 1
  )
`;

const LEGITIMATE_STATUSES = new Set([
  'draft',
  'pending',
  'processing',
  'published',
  'failed',
  'cancelled',
  'archived',
]);

function normalizeAdStatus(value: unknown): AdStatus {
  if (value === 'active' || value === 'paused' || value === 'ended') {
    return 'published';
  }
  if (typeof value === 'string' && LEGITIMATE_STATUSES.has(value)) {
    return value as AdStatus;
  }
  return 'draft';
}

export function serializeAd(row: AdRow): Ad {
  // The advertisements.status column keeps its legacy vocabulary
  // (draft/pending/active/archived); the submission is the source of truth for
  // distribution state, and the browser only ever sees the simplified status.
  const submissionStatus = row.submission_status
    ? normalizeAdStatus(row.submission_status)
    : row.status === 'archived'
      ? 'cancelled'
      : normalizeAdStatus(row.status);

  const mediaType = (row.media_type || 'image') as 'image' | 'video';
  const mediaUrl = row.media_key ? publicMediaUrl(row.media_key) : '';

  return {
    id: row.id,
    title: row.title,
    message: row.description,
    status: submissionStatus === 'draft' ? 'draft' : submissionStatus,
    thumbnail: mediaUrl || '/ad-placeholder.svg',
    mediaType,
    mediaUrl,
    mediaKey: row.media_key || undefined,
    submissionStatus,
    submittedAt: row.submitted_at || null,
    processingStartedAt: row.processing_started_at || null,
    completedAt: row.completed_at || null,
    submissionError: row.submission_error || '',
    distribution: parseSummary(row.distribution_summary) as SubmissionSummary,
    contactPhone: row.contact_phone || '',
    websiteUrl: row.website_url || '',
    instagramUrl: row.instagram_url || '',
    facebookUrl: row.facebook_url || '',
    otherSocialUrl: row.other_social_url || '',
    sentCount: Number(row.sent_count) || 0,
    deliveredCount: Number(row.delivered_count) || 0,
    readCount: Number(row.read_count) || 0,
    statusViews: Number(row.status_views) || 0,
    reachedCount: Number(row.reached_count) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAds(ownerId: string) {
  const result = await all<AdRow>(`${AD_SELECT} WHERE a.owner_id = ? ORDER BY a.created_at DESC`, [ownerId]);
  return result.map(serializeAd);
}

/** Advertisements the WhatsApp service has published, for the public gallery. */
export async function listPublicAds() {
  const result = await all<AdRow>(
    `${AD_SELECT} WHERE a.status = 'active' AND a.archived_at IS NULL
     ORDER BY COALESCE(a.published_at, a.created_at) DESC LIMIT 60`,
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

function assertMediaKey(ownerId: string, key: string) {
  if (!key.startsWith(`ads/${ownerId}/`) || key.includes('..') || key.length > 400) {
    throw new ApiError(422, 'The uploaded image does not belong to this account.');
  }
}

export async function createAdvertisement(ownerId: string, input: AdInput): Promise<Ad> {
  const draft = input.draft === true;
  if (!draft && !input.media) throw new ApiError(422, 'Upload an advertisement image before submitting.');
  if (input.media) assertMediaKey(ownerId, input.media.key);

  const id = newId();
  const now = isoNow();

  const statements: { sql: string; args: Array<string | number> }[] = [
    {
      sql: `INSERT INTO advertisements
        (id, owner_id, title, description, category, status, contact_phone, website_url,
         instagram_url, facebook_url, other_social_url, created_at, updated_at)
        VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        ownerId,
        input.title.trim(),
        input.message.trim(),
        draft ? 'draft' : 'pending',
        input.contactPhone,
        (input.websiteUrl || '').trim(),
        (input.instagramUrl || '').trim(),
        (input.facebookUrl || '').trim(),
        (input.otherSocialUrl || '').trim(),
        now,
        now,
      ],
    },
  ];
  if (input.media) {
    statements.push({
      sql: `INSERT INTO advertisement_media
        (id, advertisement_id, kind, object_key, mime_type, size_bytes, sort_order, created_at)
        VALUES (?, ?, 'image', ?, ?, ?, 0, ?)`,
      args: [newId(), id, input.media.key, input.media.mimeType, input.media.size, now],
    });
  }
  // A draft stays out of the distribution queue until it is explicitly submitted.
  if (!draft) statements.push(submissionInsertStatement(id, ownerId, now));

  await batch(statements);
  return getAd(ownerId, id);
}

export async function updateAdvertisement(ownerId: string, id: string, input: AdInput): Promise<Ad> {
  const existing = await getAdRow(ownerId, id);
  if (!existing) throw new ApiError(404, 'Advertisement not found.');
  if (existing.submission_status === 'processing') {
    throw new ApiError(409, 'Distribution has started; this advertisement can no longer be edited.');
  }
  if (existing.submission_status === 'published') {
    throw new ApiError(409, 'Published advertisements cannot be edited.');
  }
  if (existing.submission_status === 'failed' || existing.submission_status === 'cancelled') {
    throw new ApiError(409, 'This advertisement can no longer be edited.');
  }
  if (input.media) assertMediaKey(ownerId, input.media.key);

  const now = isoNow();
  const statements: { sql: string; args: Array<string | number> }[] = [
    {
      sql: `UPDATE advertisements SET
        title = ?, description = ?, contact_phone = ?, website_url = ?,
        instagram_url = ?, facebook_url = ?, other_social_url = ?, updated_at = ?
        WHERE id = ? AND owner_id = ?`,
      args: [
        input.title.trim(),
        input.message.trim(),
        input.contactPhone,
        (input.websiteUrl || '').trim(),
        (input.instagramUrl || '').trim(),
        (input.facebookUrl || '').trim(),
        (input.otherSocialUrl || '').trim(),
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
          VALUES (?, ?, 'image', ?, ?, ?, 0, ?)`,
        args: [newId(), id, input.media.key, input.media.mimeType, input.media.size, now],
      },
    );
  }
  await batch(statements);
  return getAd(ownerId, id);
}

export async function transitionAd(ownerId: string, id: string, action: 'submit' | 'archive'): Promise<Ad> {
  const ad = await getAdRow(ownerId, id);
  if (!ad) throw new ApiError(404, 'Advertisement not found.');
  const now = isoNow();

  if (action === 'submit') {
    if (ad.submission_status !== 'draft' && ad.submission_status !== null) {
      throw new ApiError(409, 'Only advertisements that have not been submitted yet can be submitted.');
    }
    if (!ad.media_key) throw new ApiError(422, 'Upload an advertisement image before submitting.');
    await transaction(async (tx) => {
      await tx.execute({
        sql: `UPDATE advertisements SET status = 'pending', updated_at = ?
          WHERE id = ? AND owner_id = ?`,
        args: [now, id, ownerId],
      });
      await tx.execute(submissionInsertStatement(id, ownerId, now));
    });
  } else if (action === 'archive') {
    if (ad.submission_status === 'processing') {
      throw new ApiError(409, 'Distribution has started; this advertisement can no longer be archived.');
    }
    await transaction(async (tx) => {
      await tx.execute({
        // advertisements.status keeps its legacy CHECK vocabulary, so an
        // archived advertisement is stored as 'archived' while its submission
        // carries the 'cancelled' state shown to the customer.
        sql: `UPDATE advertisements SET status = 'archived', archived_at = ?, updated_at = ?
          WHERE id = ? AND owner_id = ?`,
        args: [now, now, id, ownerId],
      });
      await tx.execute({
        sql: `UPDATE advertisement_submissions SET status = 'cancelled', lease_owner = NULL,
                lease_expires_at = NULL, completed_at = COALESCE(completed_at, ?), updated_at = ?
          WHERE advertisement_id = ? AND status IN ('pending', 'processing')`,
        args: [now, now, id],
      });
    });
  } else {
    throw new ApiError(400, 'Unknown advertisement action.');
  }

  return getAd(ownerId, id);
}

export async function deleteAdvertisement(ownerId: string, id: string): Promise<{ archived: boolean }> {
  const ad = await getAdRow(ownerId, id);
  if (!ad) throw new ApiError(404, 'Advertisement not found.');
  if (ad.submission_status === 'processing') {
    throw new ApiError(409, 'Distribution has started; this advertisement can no longer be deleted.');
  }
  await transaction(async (tx) => {
    await tx.execute({ sql: 'DELETE FROM advertisement_submissions WHERE advertisement_id = ?', args: [id] });
    await tx.execute({ sql: 'DELETE FROM advertisement_media WHERE advertisement_id = ?', args: [id] });
    await tx.execute({ sql: 'DELETE FROM reviews WHERE advertisement_id = ?', args: [id] });
    await tx.execute({ sql: 'DELETE FROM advertisements WHERE id = ? AND owner_id = ?', args: [id, ownerId] });
  });
  return { archived: false };
}
