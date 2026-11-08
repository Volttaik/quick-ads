import 'server-only';

import { ApiError } from '@/lib/api';
import { all, batch, isoNow, newId, one, run, transaction } from '@/lib/db/client';
import type { Ad, AdInput, AdMedia, AdMediaInput, AdStatus, CampaignStatus, PaymentStatus, SubmissionSummary } from '@/lib/types';
import { deleteMediaObjects, publicMediaUrl, verifyMediaObject } from '@/lib/storage/r2';
import { estimateCampaign, parseSummary } from '@/lib/db/submissions';
import { getSmsSettings } from '@/lib/db/sms-settings';
import { abandonOrder, getOrderByAd, orderInsertStatement } from '@/lib/db/payments';
import { campaignEnd, recordCampaignEvent } from '@/lib/db/campaigns';
import { getCurrentPackage, getPackage } from '@/lib/packages';
import { advertisementPublicUrl } from '@/lib/public-url';
import { allocateAdvertisementSlug } from '@/lib/db/identity';
import {
  markUploadsClaimed,
  mediaBelongsToOtherAdvertisement,
  mediaForAdvertisement,
  mediaForAdvertisements,
  mediaKeysForAdvertisement,
  type MediaRecord,
} from '@/lib/db/media';

export type AdRow = {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  username?: string | null;
  slug?: string | null;
  business_name?: string;
  category?: string;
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
  paused_at?: string | null;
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
  failed_count?: number | null;
  pending_count?: number | null;
  pages_count?: number | null;
  cost_kobo?: number | null;
  reached_count?: number | null;
  order_id?: string | null;
  package_code?: string | null;
  package_name?: string | null;
  amount_kobo?: number | null;
  currency?: string | null;
  target_reach?: number | null;
  duration_days?: number | null;
  starts_at?: string | null;
  ends_at?: string | null;
  campaign_status?: string | null;
  sent_today?: number | null;
  click_count?: number | null;
  order_status?: string | null;
  order_reference?: string | null;
  paid_at?: string | null;
  order_verified_at?: string | null;
  free_ad_standing_id?: string | null;
  view_count?: number | null;
};

const AD_SELECT = `
  SELECT a.*,
    u.username AS username,
    m.object_key AS media_key,
    m.kind AS media_type,
    m.mime_type AS mime_type,
    s.status AS submission_status,
    s.submitted_at AS submitted_at,
    s.processing_started_at AS processing_started_at,
    s.completed_at AS completed_at,
    s.last_error AS submission_error,
    s.distribution_summary AS distribution_summary,
    (SELECT COUNT(*) FROM sms_messages d
      WHERE d.advertisement_id = a.id AND d.status IN ('submitted', 'accepted', 'delivered')) AS sent_count,
    (SELECT COUNT(*) FROM sms_messages d
      WHERE d.advertisement_id = a.id AND d.status = 'delivered') AS delivered_count,
    (SELECT COUNT(*) FROM sms_messages d
      WHERE d.advertisement_id = a.id AND d.status IN ('failed', 'rejected')) AS failed_count,
    (SELECT COUNT(*) FROM sms_messages d
      WHERE d.advertisement_id = a.id AND d.status IN ('queued', 'submitting')) AS pending_count,
    (SELECT COALESCE(SUM(d.pages), 0) FROM sms_messages d
      WHERE d.advertisement_id = a.id) AS pages_count,
    (SELECT COALESCE(SUM(d.cost_kobo), 0) FROM sms_messages d
      WHERE d.advertisement_id = a.id) AS cost_kobo,
    (SELECT COUNT(DISTINCT d.phone) FROM sms_messages d
      WHERE d.advertisement_id = a.id AND d.status IN ('submitted', 'accepted', 'delivered')) AS reached_count,
    o.id AS order_id,
    o.package_code AS package_code,
    o.package_name AS package_name,
    o.amount_kobo AS amount_kobo,
    o.currency AS currency,
    o.target_reach AS target_reach,
    o.duration_days AS duration_days,
    o.starts_at AS starts_at,
    o.ends_at AS ends_at,
    o.campaign_status AS campaign_status,
    (SELECT COUNT(*) FROM sms_messages d
      WHERE d.advertisement_id = a.id
        AND d.status IN ('submitted', 'accepted', 'delivered')
        AND d.submitted_at >= strftime('%Y-%m-%dT00:00:00.000Z', 'now')) AS sent_today,
    (SELECT COUNT(*) FROM advertisement_clicks c
      WHERE c.advertisement_id = a.id) AS click_count,
    (SELECT COUNT(*) FROM advertisement_views v
      WHERE v.advertisement_id = a.id) AS view_count,
    o.free_ad_standing_id AS free_ad_standing_id,
    o.status AS order_status,
    o.reference AS order_reference,
    o.paid_at AS paid_at,
    o.verified_at AS order_verified_at
  FROM advertisements a
  JOIN users u ON u.id = a.owner_id
  LEFT JOIN advertisement_submissions s ON s.advertisement_id = a.id
  LEFT JOIN advertisement_orders o ON o.advertisement_id = a.id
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

export function serializeAd(row: AdRow, media: AdMedia[] = []): Ad {
  // The advertisements.status column keeps its legacy vocabulary
  // (draft/pending/active/archived); the submission is the source of truth for
  // distribution state, and the browser only ever sees the simplified status.
  // An unpaid order is shown as awaiting payment even though no submission
  // row exists yet — that row is created only after verified payment.
  const awaitingPayment = Boolean(row.order_id) && row.order_status !== 'successful';
  const cancelled = row.status === 'archived' || Boolean(row.archived_at);
  const submissionStatus: AdStatus = cancelled
    ? 'cancelled'
    : awaitingPayment
      ? 'awaiting_payment'
      : row.submission_status
        ? normalizeAdStatus(row.submission_status)
        : normalizeAdStatus(row.status);

  const firstMedia = media[0];
  const mediaType = (firstMedia?.type || row.media_type || 'image') as 'image' | 'video';
  const mediaUrl = firstMedia?.url || (row.media_key ? publicMediaUrl(row.media_key) : '');
  const paymentStatus = row.order_id ? (row.order_status as PaymentStatus) : null;
  const recorded = parseSummary(row.distribution_summary) as SubmissionSummary;
  // Recipient addresses and message ids are internal delivery identifiers.
  // The browser only ever receives campaign-level numbers; the paginated
  // report endpoint supplies display names and avatars without a JID.
  const distribution: SubmissionSummary = {
    total: Number(recorded.total) || 0,
    sent: Number(row.sent_count) || Number(recorded.sent) || 0,
    delivered: Number(row.delivered_count) || Number(recorded.delivered) || 0,
    failed: Number(row.failed_count) || Number(recorded.failed) || 0,
    pending: Number(row.pending_count) || Number(recorded.pending) || 0,
    pages: Number(row.pages_count) || Number(recorded.pages) || 0,
    costKobo: Number(row.cost_kobo) || Number(recorded.costKobo) || 0,
    skipped: Number(recorded.skipped) || 0,
    target: Number(recorded.target) || 0,
    uniqueReached: Number(recorded.uniqueReached) || Number(row.reached_count) || 0,
    shortfall: Number(recorded.shortfall) || 0,
  };
  distribution.deliveryRate =
    Number(distribution.sent) > 0
      ? Math.round(((Number(distribution.delivered) || 0) / Number(distribution.sent)) * 1000) / 10
      : 0;
  const targetReach = Number(row.target_reach) || Number(distribution.target) || 0;
  const uniqueReached = Number(row.reached_count) || Number(distribution.uniqueReached) || 0;
  const durationDays = Number(row.duration_days) || getPackage(row.package_code)?.durationDays || 0;
  const campaign: Ad['campaign'] = row.order_id
    ? {
        status: (row.campaign_status as CampaignStatus) || null,
        startsAt: row.starts_at || null,
        endsAt: row.ends_at || null,
        durationDays,
        targetReach,
        uniqueReached,
        remaining: Math.max(0, targetReach - uniqueReached),
        sentToday: Number(row.sent_today) || 0,
        progress: targetReach > 0 ? Math.min(100, Math.round((uniqueReached / targetReach) * 100)) : 0,
        shortfall: targetReach > 0 ? Math.max(0, targetReach - uniqueReached) : 0,
      }
    : null;

  return {
    id: row.id,
    title: row.title,
    message: row.description,
    username: row.username || 'business',
    slug: row.slug || '',
    media,
    businessName: row.business_name || '',
    publicUrl: advertisementPublicUrl(row.username, row.slug),
    compensationApplied: Boolean(row.free_ad_standing_id),
    views: Number(row.view_count) || 0,
    category: row.category || 'General Products & Services',
    status: submissionStatus === 'draft' ? 'draft' : submissionStatus,
    thumbnail: (media.find((item) => item.type === 'image')?.url || mediaUrl) || '/ad-placeholder.svg',
    mediaType,
    mediaUrl,
    mediaKey: row.media_key || undefined,
    submissionStatus,
    paused: Boolean(row.paused_at),
    pausedAt: row.paused_at || null,
    submittedAt: row.submitted_at || null,
    processingStartedAt: row.processing_started_at || null,
    completedAt: row.completed_at || null,
    submissionError: row.submission_error || '',
    distribution,
    contactPhone: row.contact_phone || '',
    websiteUrl: row.website_url || '',
    instagramUrl: row.instagram_url || '',
    facebookUrl: row.facebook_url || '',
    otherSocialUrl: row.other_social_url || '',
    sentCount: Number(row.sent_count) || 0,
    deliveredCount: Number(row.delivered_count) || 0,
    failedCount: Number(row.failed_count) || 0,
    pendingCount: Number(row.pending_count) || 0,
    pages: Number(row.pages_count) || 0,
    costKobo: Number(row.cost_kobo) || 0,
    deliveryRate: distribution.deliveryRate || 0,
    reachedCount: uniqueReached,
    sentToday: Number(row.sent_today) || 0,
    clicks: Number(row.click_count) || 0,
    campaign,
    paymentStatus,
    paymentReference: row.order_reference || '',
    package: row.order_id
      ? {
          code: row.package_code || '',
          name: row.package_name || '',
          price: row.free_ad_standing_id ? 0 : Number(row.amount_kobo) / 100,
          amountKobo: row.free_ad_standing_id ? 0 : Number(row.amount_kobo) || 0,
          currency: row.currency || 'NGN',
          targetReach,
          durationDays,
        }
      : null,
    paidAt: row.paid_at || null,
    paymentVerifiedAt: row.order_verified_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAds(ownerId: string) {
  const result = await all<AdRow>(
    `${AD_SELECT} WHERE a.owner_id = ? AND a.archived_at IS NULL ORDER BY a.created_at DESC`,
    [ownerId],
  );
  const media = await mediaForAdvertisements(result.map((row) => row.id));
  return result.map((row) => serializeAd(row, media.get(row.id) || []));
}

/** Advertisements the SMS worker has published, for the public gallery. */
export async function listPublicAds() {
  const result = await all<AdRow>(
    `${AD_SELECT} WHERE a.status = 'active' AND a.archived_at IS NULL AND a.paused_at IS NULL
     ORDER BY COALESCE(a.published_at, a.created_at) DESC LIMIT 60`,
  );
  const media = await mediaForAdvertisements(result.map((row) => row.id));
  return result.map((row) => serializeAd(row, media.get(row.id) || []));
}

export async function getAdRow(ownerId: string, id: string) {
  return one<AdRow>(`${AD_SELECT} WHERE a.id = ? AND a.owner_id = ?`, [id, ownerId]);
}

export async function getAd(ownerId: string, id: string) {
  const row = await getAdRow(ownerId, id);
  if (!row) throw new ApiError(404, 'Advertisement not found.');
  return serializeAd(row, await mediaForAdvertisement(id));
}

type WriteStatement = { sql: string; args: Array<string | number | null> };
type PreparedMedia = AdMediaInput & { sortOrder: number };

function assertMediaKey(ownerId: string, key: string) {
  if (!key.startsWith(`ads/${ownerId}/`) || key.includes('..') || key.length > 400) {
    throw new ApiError(422, 'An uploaded file does not belong to this account.');
  }
}

/**
 * Validates every attachment server-side. Existing rows keep their stored
 * metadata; new uploads must exist in R2 with the declared type and size.
 */
async function prepareMedia(
  ownerId: string,
  advertisementId: string | null,
  inputs: AdMediaInput[],
  current: MediaRecord[] = [],
): Promise<{ items: PreparedMedia[]; removedKeys: string[] }> {
  const currentByKey = new Map(current.map((row) => [row.object_key, row]));
  const requestedKeys = new Set(inputs.map((item) => item.key));
  const items: PreparedMedia[] = [];
  for (const [index, input] of inputs.entries()) {
    assertMediaKey(ownerId, input.key);
    const existing = currentByKey.get(input.key);
    if (existing) {
      const kind = existing.kind === 'video' ? 'video' : 'image';
      if (kind !== input.type) throw new ApiError(422, 'The media type changed unexpectedly. Reload and try again.');
      items.push({
        key: existing.object_key,
        type: kind,
        mimeType: existing.mime_type,
        size: Number(existing.size_bytes) || input.size,
        altText: input.altText || existing.alt_text,
        width: existing.width ?? input.width,
        height: existing.height ?? input.height,
        durationSeconds: existing.duration_seconds ?? input.durationSeconds,
        sortOrder: index,
      });
      continue;
    }
    if (advertisementId && (await mediaBelongsToOtherAdvertisement(input.key, advertisementId))) {
      throw new ApiError(409, 'That uploaded file is already attached to another advertisement.');
    }
    const verified = await verifyMediaObject({
      key: input.key,
      contentType: input.mimeType,
      size: input.size,
      kind: input.type,
    });
    items.push({ ...input, mimeType: verified.mimeType, size: verified.size, sortOrder: index });
  }
  return {
    items,
    removedKeys: current
      .filter((row) => !requestedKeys.has(row.object_key))
      .map((row) => row.object_key),
  };
}

function mediaInsertStatements(advertisementId: string, items: PreparedMedia[], now: string): WriteStatement[] {
  return items.map((item) => ({
    sql: `INSERT INTO advertisement_media
      (id, advertisement_id, kind, object_key, mime_type, size_bytes, sort_order,
       alt_text, width, height, duration_seconds, is_public, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    args: [
      newId(),
      advertisementId,
      item.type,
      item.key,
      item.mimeType,
      item.size,
      item.sortOrder,
      String(item.altText || '').slice(0, 160),
      item.width ?? null,
      item.height ?? null,
      item.durationSeconds ?? null,
      now,
      now,
    ],
  }));
}

export async function createAdvertisement(ownerId: string, input: AdInput): Promise<Ad> {
  if (input.freeAdStandingId) return createCompensatedAdvertisement(ownerId, input);
  const draft = input.draft === true;
  const businessName = String(input.businessName || '').trim().slice(0, 60);
  const selectedPackage = getCurrentPackage(input.packageCode);
  if (!draft && !selectedPackage) {
    throw new ApiError(422, 'Choose an advertising package before submitting.');
  }

  const media = input.media !== undefined ? await prepareMedia(ownerId, null, input.media) : { items: [], removedKeys: [] };
  const id = newId();
  const now = isoNow();
  const slug = await allocateAdvertisementSlug(ownerId, input.title);

  const statements: WriteStatement[] = [
    {
      sql: `INSERT INTO advertisements
        (id, owner_id, title, description, slug, business_name, category, status, contact_phone, website_url,
         instagram_url, facebook_url, other_social_url, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        ownerId,
        input.title.trim(),
        input.message.trim(),
        slug,
        businessName,
        input.category || 'General Products & Services',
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
    ...mediaInsertStatements(id, media.items, now),
  ];
  // A campaign is created unpaid. Payment verification creates the
  // submission, so an unpaid advertisement can never reach the delivery queue.
  if (!draft && selectedPackage) {
    statements.push(orderInsertStatement({ advertisementId: id, ownerId, package: selectedPackage, now }));
  }

  await batch(statements);
  await markUploadsClaimed(ownerId, media.items.map((item) => item.key));
  if (!draft && selectedPackage) {
    await snapshotAdvertisementPricing(id).catch(() => undefined);
  }
  return getAd(ownerId, id);
}

/** Keeps the pre-payment SMS page/cost estimate on the order current. */
async function snapshotAdvertisementPricing(advertisementId: string) {
  const ad = await one<{
    title: string;
    description: string;
    business_name: string;
    website_url: string;
    contact_phone: string;
    username: string;
    slug: string;
  }>(
    `SELECT a.title, a.description, a.business_name, a.website_url, a.contact_phone,
            u.username, a.slug
       FROM advertisements a JOIN users u ON u.id = a.owner_id WHERE a.id = ?`,
    [advertisementId],
  );
  const order = await getOrderByAd(advertisementId);
  if (!ad || !order) return;
  const settings = await getSmsSettings();
  const estimate = estimateCampaign({
    businessName: ad.business_name,
    websiteUrl: ad.website_url,
    adUrl: advertisementPublicUrl(ad.username, ad.slug),
    recipients: Number(order.target_reach) || 0,
    priceKobo: Number(order.amount_kobo) || 0,
    costPerPageKobo: settings.costPerPageKobo,
  });
  await run(
    `UPDATE advertisement_orders
        SET price_per_page_kobo = ?, estimated_pages = ?, estimated_cost_kobo = ?, updated_at = ?
      WHERE id = ? AND status != 'successful'`,
    [settings.costPerPageKobo, estimate.pages, estimate.estimatedCostKobo, nowIso(), order.id],
  );
}

function nowIso() {
  return new Date().toISOString();
}

/** Creates a replacement campaign against a claimed Free Ad Standing. */
async function createCompensatedAdvertisement(ownerId: string, input: AdInput): Promise<Ad> {
  const standingId = input.freeAdStandingId;
  if (!standingId) throw new ApiError(422, 'Choose the complimentary placement to use.');
  const standing = await one<{
    id: string;
    owner_id: string;
    original_order_id: string;
    package_code: string;
    package_name: string;
    package_price_kobo: number;
    target_reach: number;
    duration_days: number;
    status: string;
  }>('SELECT * FROM free_ad_standings WHERE id = ? AND owner_id = ?', [standingId, ownerId]);
  if (!standing) throw new ApiError(404, 'Free advertisement placement not found.');
  if (standing.status !== 'available') {
    throw new ApiError(409, 'This complimentary placement has already been used.');
  }
  const media = input.media !== undefined ? await prepareMedia(ownerId, null, input.media) : { items: [], removedKeys: [] };

  const settings = await getSmsSettings();
  const businessName = String(input.businessName || '').trim().slice(0, 60);
  const targetReach = Math.max(1, Number(standing.target_reach) || 100);
  const durationDays = Math.max(1, Number(standing.duration_days) || 7);
  const id = newId();
  const now = isoNow();
  const slug = await allocateAdvertisementSlug(ownerId, input.title);
  const endsAt = campaignEnd(now, durationDays);
  const estimate = estimateCampaign({
    businessName,
    websiteUrl: input.websiteUrl,
    adUrl: advertisementPublicUrl(
      (await one<{ username: string }>('SELECT username FROM users WHERE id = ?', [ownerId]))?.username,
      slug,
    ),
    recipients: targetReach,
    priceKobo: 0,
    costPerPageKobo: settings.costPerPageKobo,
  });

  await transaction(async (tx) => {
    // Atomically consume the standing. A retry or a second browser tab can
    // never redeem the same purchase twice.
    const claimed = await tx.execute({
      sql: `UPDATE free_ad_standings
              SET status = 'redeemed', redeemed_at = ?, replacement_advertisement_id = ?, updated_at = ?
            WHERE id = ? AND owner_id = ? AND status = 'available'`,
      args: [now, id, now, standing.id, ownerId],
    });
    if (Number(claimed.rowsAffected) !== 1) {
      throw new ApiError(409, 'This complimentary placement has already been used.');
    }
    await tx.execute({
      sql: `INSERT INTO advertisements
        (id, owner_id, title, description, slug, business_name, category, status, contact_phone, website_url,
         instagram_url, facebook_url, other_social_url, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        ownerId,
        input.title.trim(),
        input.message.trim(),
        slug,
        businessName,
        input.category || 'General Products & Services',
        input.contactPhone,
        (input.websiteUrl || '').trim(),
        (input.instagramUrl || '').trim(),
        (input.facebookUrl || '').trim(),
        (input.otherSocialUrl || '').trim(),
        now,
        now,
      ],
    });
    for (const statement of mediaInsertStatements(id, media.items, now)) {
      await tx.execute(statement);
    }
    await tx.execute({
      // The legacy order table requires a positive amount. A complimentary
      // order stores a non-charged one-kobo bookkeeping value; the real
      // package value and the audit link live in free_ad_standings.
      sql: `INSERT INTO advertisement_orders
        (id, advertisement_id, owner_id, package_code, package_name, amount_kobo,
         currency, target_reach, duration_days, status, reference, paid_at, verified_at,
         starts_at, ends_at, campaign_status, daily_delivery_allowance,
         price_per_page_kobo, estimated_pages, estimated_cost_kobo, free_ad_standing_id,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, 'NGN', ?, ?, 'successful', ?, ?, ?, ?, ?, 'active', 10, ?, ?, ?, ?, ?, ?)`,
      args: [
        newId(),
        id,
        ownerId,
        standing.package_code,
        standing.package_name,
        targetReach,
        durationDays,
        `free_${standing.id}`,
        now,
        now,
        now,
        endsAt,
        settings.costPerPageKobo,
        estimate.pages,
        estimate.estimatedCostKobo,
        standing.id,
        now,
        now,
      ],
    });
    await tx.execute({
      sql: `INSERT INTO advertisement_submissions
        (id, advertisement_id, owner_id, status, submitted_at, available_at, created_at, updated_at)
        VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)`,
      args: [newId(), id, ownerId, now, now, now, now],
    });
  });

  await markUploadsClaimed(ownerId, media.items.map((item) => item.key));
  await recordCampaignEvent({
    advertisementId: id,
    eventType: 'compensation_applied',
    eventKey: `compensation:${standing.id}`,
    metadata: {
      originalOrderId: standing.original_order_id,
      standingId: standing.id,
      packageName: standing.package_name,
      targetReach,
    },
    at: now,
  }).catch(() => undefined);

  return getAd(ownerId, id);
}

export async function updateAdvertisement(ownerId: string, id: string, input: AdInput): Promise<Ad> {
  const existing = await getAdRow(ownerId, id);
  if (!existing) throw new ApiError(404, 'Advertisement not found.');
  // Active and paused advertisements remain editable. The SMS worker reads
  // the advertisement row for every batch, so corrected copy, links and the
  // contact number are used by all subsequent deliveries.
  if (existing.archived_at || existing.status === 'archived') {
    throw new ApiError(409, 'Deleted advertisements can no longer be edited.');
  }
  const order = await getOrderByAd(id);
  const selectedPackage = input.packageCode ? getPackage(input.packageCode) : null;
  if (input.packageCode && !selectedPackage) {
    throw new ApiError(422, 'Choose a valid advertising package.');
  }
  if (order?.status === 'successful' && selectedPackage && selectedPackage.code !== order.package_code) {
    throw new ApiError(409, 'The package cannot be changed after payment.');
  }
  const currentMedia = input.media !== undefined
    ? await all<MediaRecord>('SELECT * FROM advertisement_media WHERE advertisement_id = ?', [id])
    : [];
  const preparedMedia = input.media !== undefined
    ? await prepareMedia(ownerId, id, input.media, currentMedia)
    : null;

  const now = isoNow();
  const statements: WriteStatement[] = [
    {
      sql: `UPDATE advertisements SET
        title = ?, description = ?, business_name = ?, category = ?, contact_phone = ?, website_url = ?,
        instagram_url = ?, facebook_url = ?, other_social_url = ?, updated_at = ?
        WHERE id = ? AND owner_id = ?`,
      args: [
        input.title.trim(),
        input.message.trim(),
        String(input.businessName || existing.business_name || '').trim().slice(0, 60),
        input.category || 'General Products & Services',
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
  if (preparedMedia) {
    statements.push({ sql: 'DELETE FROM advertisement_media WHERE advertisement_id = ?', args: [id] });
    statements.push(...mediaInsertStatements(id, preparedMedia.items, now));
  }
  await batch(statements);
  if (preparedMedia) {
    await markUploadsClaimed(ownerId, preparedMedia.items.map((item) => item.key));
    await deleteMediaObjects(preparedMedia.removedKeys);
  }

  // A package change is only possible before payment, and updates the order
  // snapshot together with its amount and reach target.
  if (order && order.status !== 'successful' && selectedPackage && selectedPackage.code !== order.package_code) {
    await run(
      `UPDATE advertisement_orders
          SET package_code = ?, package_name = ?, amount_kobo = ?, target_reach = ?,
              status = 'pending', reference = NULL, updated_at = ?
        WHERE id = ? AND status != 'successful'`,
      [
        selectedPackage.code,
        selectedPackage.name,
        Math.round(selectedPackage.price * 100),
        selectedPackage.targetReach,
        now,
        order.id,
      ],
    );
  }

  return getAd(ownerId, id);
}

export async function transitionAd(
  ownerId: string,
  id: string,
  action: 'submit' | 'pause' | 'resume',
): Promise<Ad> {
  const ad = await getAdRow(ownerId, id);
  if (!ad) throw new ApiError(404, 'Advertisement not found.');
  const now = isoNow();

  if (action === 'submit') {
    if (ad.submission_status !== 'draft' && ad.submission_status !== null) {
      throw new ApiError(409, 'Only advertisements that have not been submitted yet can be submitted.');
    }
    const order = await getOrderByAd(id);
    if (!order || order.status !== 'successful') {
      throw new ApiError(409, 'Complete payment before submitting this advertisement.');
    }
    await transaction(async (tx) => {
      await tx.execute({
        sql: `UPDATE advertisements SET status = 'pending', updated_at = ?
          WHERE id = ? AND owner_id = ?`,
        args: [now, id, ownerId],
      });
      await tx.execute({
        sql: `INSERT OR IGNORE INTO advertisement_submissions
          (id, advertisement_id, owner_id, status, submitted_at, available_at, created_at, updated_at)
          VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)`,
        args: [newId(), id, ownerId, now, now, now, now],
      });
    });
    await snapshotAdvertisementPricing(id).catch(() => undefined);
  } else if (action === 'pause') {
    if (ad.archived_at || ad.status === 'archived') {
      throw new ApiError(409, 'Deleted advertisements cannot be paused.');
    }
    if (!['pending', 'processing', 'published'].includes(ad.submission_status || '')) {
      throw new ApiError(409, 'Only a submitted advertisement can be paused.');
    }
    if (ad.paused_at) return getAd(ownerId, id);
    // paused_at is the only state that changes. The order, payment record,
    // purchased window and delivery history stay exactly as they were.
    await run(
      `UPDATE advertisements SET paused_at = ?, updated_at = ?
        WHERE id = ? AND owner_id = ? AND archived_at IS NULL`,
      [now, now, id, ownerId],
    );
    await recordCampaignEvent({
      advertisementId: id,
      eventType: 'advertisement_paused',
      eventKey: `advertisement_paused:${now}`,
      metadata: { reason: 'Paused by the advertiser.' },
      at: now,
    }).catch(() => undefined);
  } else if (action === 'resume') {
    if (ad.archived_at || ad.status === 'archived') {
      throw new ApiError(409, 'Deleted advertisements cannot be resumed.');
    }
    if (!ad.paused_at) return getAd(ownerId, id);
    await transaction(async (tx) => {
      await tx.execute({
        sql: `UPDATE advertisements SET paused_at = NULL, updated_at = ?
          WHERE id = ? AND owner_id = ?`,
        args: [now, id, ownerId],
      });
      // A pending campaign becomes claimable immediately instead of waiting
      // for a slot that was scheduled before it was paused.
      await tx.execute({
        sql: `UPDATE advertisement_submissions SET available_at = ?, updated_at = ?
          WHERE advertisement_id = ? AND status = 'pending'`,
        args: [now, now, id],
      });
    });
    await recordCampaignEvent({
      advertisementId: id,
      eventType: 'advertisement_resumed',
      eventKey: `advertisement_resumed:${now}`,
      metadata: { reason: 'Resumed by the advertiser.' },
      at: now,
    }).catch(() => undefined);
  } else {
    throw new ApiError(400, 'Unknown advertisement action.');
  }

  return getAd(ownerId, id);
}

export async function deleteAdvertisement(
  ownerId: string,
  id: string,
): Promise<{ deleted: boolean; deactivated: boolean }> {
  const ad = await getAdRow(ownerId, id);
  if (!ad) throw new ApiError(404, 'Advertisement not found.');
  const now = isoNow();
  const order = await getOrderByAd(id);
  const hasHistory = Boolean(order) || Boolean(ad.submission_status) || Number(ad.sent_count) > 0;
  const mediaKeys = await mediaKeysForAdvertisement(id);

  // A pure draft has no payment or delivery history, so removing it is safe.
  if (!hasHistory) {
    await transaction(async (tx) => {
      await tx.execute({ sql: 'DELETE FROM advertisement_media WHERE advertisement_id = ?', args: [id] });
      await tx.execute({ sql: 'DELETE FROM reviews WHERE advertisement_id = ?', args: [id] });
      await tx.execute({ sql: 'DELETE FROM advertisements WHERE id = ? AND owner_id = ?', args: [id, ownerId] });
    });
    await deleteMediaObjects(mediaKeys);
    return { deleted: true, deactivated: false };
  }

  // Paid or already-processed campaigns are deactivated, never erased. The
  // order, verified payment, delivery ledger and campaign events stay intact.
  await transaction(async (tx) => {
    await tx.execute({
      sql: `UPDATE advertisements SET status = 'archived', archived_at = ?, paused_at = NULL, updated_at = ?
        WHERE id = ? AND owner_id = ?`,
      args: [now, now, id, ownerId],
    });
    await tx.execute({
      sql: `UPDATE advertisement_submissions SET status = 'cancelled', lease_owner = NULL,
              lease_expires_at = NULL, completed_at = COALESCE(completed_at, ?), updated_at = ?
        WHERE advertisement_id = ? AND status IN ('pending', 'processing')`,
      args: [now, now, id],
    });
    // Queued messages that were never claimed stop immediately. Delivered and
    // submitted records are untouched for audit.
    await tx.execute({
      sql: `UPDATE sms_messages SET status = 'skipped', error = 'The campaign was deleted by the advertiser.',
              next_attempt_at = NULL, updated_at = ?
        WHERE advertisement_id = ? AND status = 'queued'`,
      args: [now, id],
    });
    await tx.execute({
      sql: `UPDATE advertisement_orders SET campaign_status = 'cancelled', updated_at = ?
        WHERE advertisement_id = ? AND campaign_status IN ('scheduled','active')`,
      args: [now, id],
    });
    // The public page is gone, so its creative can be removed. Payment and
    // delivery records are preserved independently of the media rows.
    await tx.execute({ sql: 'DELETE FROM advertisement_media WHERE advertisement_id = ?', args: [id] });
  });
  await deleteMediaObjects(mediaKeys);
  await abandonOrder(id);
  await recordCampaignEvent({
    advertisementId: id,
    eventType: 'campaign_deleted',
    eventKey: `campaign_deleted:${now}`,
    metadata: { reason: 'Deleted by the advertiser. Payment and delivery records were preserved.' },
    at: now,
  }).catch(() => undefined);
  return { deleted: false, deactivated: true };
}
