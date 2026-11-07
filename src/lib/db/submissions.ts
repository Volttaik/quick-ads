import 'server-only';

import { ApiError } from '@/lib/api';
import { all, batch, isoNow, newId, one, run } from '@/lib/db/client';
import { createNotification } from '@/lib/db/notifications';
import { markParticipantAdvertisement } from '@/lib/db/participants';
import { markAudienceAdvertisement } from '@/lib/db/audience';
import {
  calculateDailyQuota,
  expireEndedCampaigns,
  nextUtcMidnight,
  recordCampaignEvent,
  sentTodayForAdvertisement,
  utcDayStart,
} from '@/lib/db/campaigns';
import { signedDownloadUrl } from '@/lib/storage/r2';
import type { SubmissionStatus, SubmissionSummary } from '@/lib/types';

const LEASE_MINUTES = 15;

export type SubmissionRow = {
  id: string;
  advertisement_id: string;
  owner_id: string;
  status: SubmissionStatus;
  attempts: number;
  max_attempts: number;
  available_at: string | null;
  lease_owner: string | null;
  lease_expires_at: string | null;
  processing_started_at: string | null;
  completed_at: string | null;
  distribution_summary: string;
  last_error: string;
  submitted_at: string;
  created_at: string;
  updated_at: string;
};

type SubmissionDetailRow = SubmissionRow & {
  title: string;
  description: string;
  category: string | null;
  contact_phone: string;
  website_url: string;
  instagram_url: string;
  facebook_url: string;
  other_social_url: string;
  paused_at: string | null;
  media_key: string | null;
  media_type: 'image' | 'video' | null;
  mime_type: string | null;
  package_code: string | null;
  package_name: string | null;
  target_reach: number | null;
  amount_kobo: number | null;
  currency: string | null;
  duration_days: number | null;
  starts_at: string | null;
  ends_at: string | null;
  campaign_status: string | null;
  daily_delivery_allowance: number | null;
};

export type SubmissionCampaign = {
  startsAt: string | null;
  endsAt: string | null;
  durationDays: number;
  targetReach: number;
  uniqueReached: number;
  remainingTarget: number;
  dailyQuota: number;
  sentToday: number;
  dailyRemaining: number;
  expired: boolean;
  performance: { sent: number; delivered: number; read: number; failed: number };
};

export type SubmissionPayload = {
  submissionId: string;
  advertisementId: string;
  ownerId: string;
  status: SubmissionStatus;
  attempts: number;
  title: string;
  message: string;
  category: string;
  contactPhone: string;
  websiteUrl: string;
  instagramUrl: string;
  facebookUrl: string;
  otherSocialUrl: string;
  submittedAt: string;
  /** Package purchased for this campaign; target 0 means a legacy submission. */
  packageCode: string;
  packageName: string;
  packageTarget: number;
  packageAmountKobo: number;
  currency: string;
  media: { url: string; type: 'image' | 'video'; mimeType: string } | null;
  /** True when the advertiser paused the advertisement while this batch ran. */
  paused: boolean;
  /** Purchased distribution window; null for legacy campaigns without an order. */
  campaign: SubmissionCampaign | null;
  /** Destinations already delivered for this submission (retry/restart safety). */
  alreadySent: { address: string; type: 'recipient' | 'group' | 'status' }[];
};

export type DistributionDestinationResult = {
  address: string;
  type: 'recipient' | 'group' | 'status';
  status: 'sent' | 'delivered' | 'read' | 'failed' | 'skipped';
  messageId?: string;
  error?: string;
  recipientId?: string;
};

export type DistributionSummary = {
  total?: number;
  sent?: number;
  delivered?: number;
  read?: number;
  statusViews?: number;
  target?: number;
  uniqueReached?: number;
  shortfall?: number;
  failed?: number;
  skipped?: number;
  destinations?: DistributionDestinationResult[];
};

/** Statement used by the advertisement transaction so an ad can never exist without its queue row. */
export function submissionInsertStatement(
  advertisementId: string,
  ownerId: string,
  now: string,
): { sql: string; args: string[] } {
  return {
    sql: `INSERT INTO advertisement_submissions
      (id, advertisement_id, owner_id, status, submitted_at, available_at, created_at, updated_at)
      VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)`,
    args: [newId(), advertisementId, ownerId, now, now, now, now],
  };
}

export function parseSummary(raw: string | null | undefined): SubmissionSummary {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as SubmissionSummary) : {};
  } catch {
    return {};
  }
}

function leaseTimestamp() {
  return new Date(Date.now() + LEASE_MINUTES * 60 * 1000).toISOString();
}

/**
 * Releases expired leases. Attempts already ran out are marked failed so a
 * broken submission cannot loop forever; the rest return to the queue.
 */
async function releaseExpiredLeases(now: string) {
  await run(
    `UPDATE advertisement_submissions
        SET status = 'failed', lease_owner = NULL, lease_expires_at = NULL,
            completed_at = ?, last_error = CASE WHEN last_error = '' THEN 'Processing lease expired before the service reported a result.' ELSE last_error END,
            updated_at = ?
      WHERE status = 'processing' AND lease_expires_at IS NOT NULL AND lease_expires_at < ?
        AND attempts >= max_attempts`,
    [now, now, now],
  );
  await run(
    `UPDATE advertisement_submissions
        SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL,
            available_at = ?, last_error = CASE WHEN last_error = '' THEN 'The service restarted while processing this submission; it was requeued.' ELSE last_error END,
            updated_at = ?
      WHERE status = 'processing' AND lease_expires_at IS NOT NULL AND lease_expires_at < ?
        AND attempts < max_attempts`,
    [now, now, now],
  );
}

export async function claimSubmission(workerId: string): Promise<SubmissionPayload | null> {
  const now = isoNow();
  const lease = leaseTimestamp();
  const dayStart = utcDayStart().toISOString();
  // A campaign whose purchased period has elapsed must not send again.
  await expireEndedCampaigns(now);
  await releaseExpiredLeases(now);

  // The daily allowance is enforced here, in the scheduler, and not only in
  // the WhatsApp service. A candidate that has already received its allowance
  // today is skipped until the UTC day resets.
  const candidates = await all<{
    id: string;
    order_id: string | null;
    target_reach: number | null;
    ends_at: string | null;
    daily_delivery_allowance: number | null;
    sent_today: number;
    reached: number;
  }>(
    `SELECT s.id, o.id AS order_id, o.target_reach, o.ends_at, o.daily_delivery_allowance,
        (SELECT COUNT(*) FROM advertisement_distributions d
          WHERE d.advertisement_id = s.advertisement_id AND d.destination_type = 'recipient'
            AND d.status IN ('sent', 'delivered', 'read') AND d.sent_at >= ?) AS sent_today,
        (SELECT COUNT(DISTINCT d.destination_address) FROM advertisement_distributions d
          WHERE d.advertisement_id = s.advertisement_id AND d.destination_type = 'recipient'
            AND d.status IN ('sent', 'delivered', 'read')) AS reached
       FROM advertisement_submissions s
       LEFT JOIN advertisement_orders o ON o.advertisement_id = s.advertisement_id
       JOIN advertisements a ON a.id = s.advertisement_id
      WHERE s.status = 'pending' AND s.attempts < s.max_attempts
        AND (s.available_at IS NULL OR s.available_at <= ?)
        AND a.archived_at IS NULL
        AND a.paused_at IS NULL
        AND (o.id IS NULL OR o.status = 'successful')
        AND (o.id IS NULL OR o.starts_at IS NULL OR o.starts_at <= ?)
      ORDER BY s.submitted_at ASC LIMIT 25`,
    [dayStart, now, now],
  );

  for (const candidate of candidates) {
    if (candidate.order_id) {
      const quota = calculateDailyQuota({
        target: Number(candidate.target_reach) || 0,
        reached: Number(candidate.reached) || 0,
        endsAt: candidate.ends_at,
        allowance: Number(candidate.daily_delivery_allowance) || undefined,
      });
      // A zero quota means the target is already met; the campaign is still
      // claimed so the service can record its final result.
      if (quota > 0 && Number(candidate.sent_today) >= quota) continue;
    }

    const claimed = await run(
      `UPDATE advertisement_submissions
          SET status = 'processing', attempts = attempts + 1, lease_owner = ?,
              lease_expires_at = ?, processing_started_at = ?, last_error = '', updated_at = ?
        WHERE id = ? AND status = 'pending' AND attempts < max_attempts
          AND (available_at IS NULL OR available_at <= ?)`,
      [workerId, lease, now, now, candidate.id, now],
    );
    if (claimed.rowsAffected === 1) return getSubmissionPayload(candidate.id);
  }
  return null;
}

export async function getSubmissionPayload(id: string): Promise<SubmissionPayload> {
  const row = await one<SubmissionDetailRow>(
    `SELECT s.*, a.title, a.description, a.category, a.contact_phone, a.website_url,
            a.instagram_url, a.facebook_url, a.other_social_url, a.paused_at,
            m.object_key AS media_key, m.kind AS media_type, m.mime_type,
            o.package_code, o.package_name, o.target_reach, o.amount_kobo, o.currency,
            o.duration_days, o.starts_at, o.ends_at, o.campaign_status,
            o.daily_delivery_allowance
       FROM advertisement_submissions s
       JOIN advertisements a ON a.id = s.advertisement_id
       LEFT JOIN advertisement_orders o ON o.advertisement_id = a.id
       LEFT JOIN advertisement_media m ON m.id = (
         SELECT id FROM advertisement_media WHERE advertisement_id = a.id
         ORDER BY sort_order ASC LIMIT 1
       )
      WHERE s.id = ?`,
    [id],
  );
  if (!row) throw new ApiError(404, 'Submission not found.');

  // The bot records every destination as soon as WhatsApp accepts it. A
  // retry after a partial failure or a restart must not send it twice.
  const sentRows = await all<{ destination_type: 'recipient' | 'group' | 'status'; destination_address: string }>(
    `SELECT destination_type, destination_address FROM advertisement_distributions
      WHERE submission_id = ? AND status IN ('sent', 'delivered', 'read')`,
    [id],
  );

  const reachedRow = await one<{ total: number }>(
    `SELECT COUNT(DISTINCT destination_address) AS total FROM advertisement_distributions
      WHERE advertisement_id = ? AND destination_type = 'recipient'
        AND status IN ('sent', 'delivered', 'read')`,
    [row.advertisement_id],
  );
  const uniqueReached = Number(reachedRow?.total) || 0;
  const performanceRow = await one<{
    sent: number;
    delivered: number;
    read_count: number;
    failed: number;
  }>(
    `SELECT
       COALESCE(SUM(CASE WHEN destination_type = 'recipient' AND status IN ('sent','delivered','read') THEN 1 ELSE 0 END), 0) AS sent,
       COALESCE(SUM(CASE WHEN destination_type = 'recipient' AND delivered_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS delivered,
       COALESCE(SUM(CASE WHEN destination_type = 'recipient' AND read_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS read_count,
       COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed
     FROM advertisement_distributions WHERE advertisement_id = ?`,
    [row.advertisement_id],
  );
  const performance = {
    sent: Number(performanceRow?.sent) || 0,
    delivered: Number(performanceRow?.delivered) || 0,
    read: Number(performanceRow?.read_count) || 0,
    failed: Number(performanceRow?.failed) || 0,
  };
  const targetReach = Number(row.target_reach) || 0;
  const durationDays = Number(row.duration_days) || 0;
  const dailyAllowance = Number(row.daily_delivery_allowance) || undefined;
  const campaignStarted = Boolean(row.starts_at);
  const campaign = campaignStarted
    ? (() => {
        const sentToday = 0;
        return {
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          durationDays,
          targetReach,
          uniqueReached,
          remainingTarget: Math.max(0, targetReach - uniqueReached),
          dailyQuota: calculateDailyQuota({
            target: targetReach,
            reached: uniqueReached,
            endsAt: row.ends_at,
            allowance: dailyAllowance,
          }),
          sentToday,
          dailyRemaining: 0,
          expired: Boolean(row.ends_at && Date.parse(row.ends_at) <= Date.now()),
          performance,
        };
      })()
    : null;
  if (campaign) {
    campaign.sentToday = await sentTodayForAdvertisement(row.advertisement_id);
    campaign.dailyRemaining = Math.max(0, campaign.dailyQuota - campaign.sentToday);
  }

  return {
    submissionId: row.id,
    advertisementId: row.advertisement_id,
    ownerId: row.owner_id,
    status: row.status,
    attempts: Number(row.attempts) || 0,
    title: row.title,
    message: row.description,
    category: row.category || '',
    contactPhone: row.contact_phone,
    websiteUrl: row.website_url,
    instagramUrl: row.instagram_url,
    facebookUrl: row.facebook_url,
    otherSocialUrl: row.other_social_url,
    submittedAt: row.submitted_at,
    packageCode: row.package_code || '',
    packageName: row.package_name || '',
    packageTarget: Number(row.target_reach) || 0,
    packageAmountKobo: Number(row.amount_kobo) || 0,
    currency: row.currency || 'NGN',
    media: row.media_key
      ? {
          url: await signedDownloadUrl(row.media_key),
          type: row.media_type === 'video' ? 'video' : 'image',
          mimeType: row.mime_type || (row.media_type === 'video' ? 'video/mp4' : 'image/jpeg'),
        }
      : null,
    paused: Boolean(row.paused_at),
    campaign,
    alreadySent: sentRows.map((item) => ({ address: item.destination_address, type: item.destination_type })),
  };
}

/**
 * Records a destination as soon as WhatsApp returns a message id. The row is
 * the system's distribution history: it feeds the customer's performance
 * numbers and prevents duplicate sends on a retry or service restart.
 */
async function markRecipientAdvertisement(
  advertisementId: string,
  recipientId: string | undefined,
  now: string,
) {
  if (!recipientId) return;
  await run(
    `UPDATE whatsapp_audience
        SET last_advertisement_id = ?, last_advertisement_at = ?, updated_at = ?
      WHERE id = ?`,
    [advertisementId, now, now, recipientId],
  ).catch(() => undefined);
}

export async function recordDestinationSent(input: {
  id: string;
  workerId: string;
  destination: {
    address: string;
    type: 'recipient' | 'group' | 'status';
    messageId?: string;
    recipientId?: string;
  };
}) {
  const row = await one<SubmissionRow>('SELECT * FROM advertisement_submissions WHERE id = ?', [input.id]);
  if (!row) throw new ApiError(404, 'Submission not found.');
  if (row.status !== 'processing') throw new ApiError(409, `Submission is ${row.status}, not processing.`);
  if (row.lease_owner && row.lease_owner !== input.workerId) {
    throw new ApiError(409, 'This submission is leased to another worker.');
  }

  const now = isoNow();
  const existing = await one<{ id: string; status: string }>(
    `SELECT id, status FROM advertisement_distributions
      WHERE submission_id = ? AND destination_type = ? AND destination_address = ?
      ORDER BY created_at ASC LIMIT 1`,
    [input.id, input.destination.type, input.destination.address],
  );

  if (existing) {
    await run(
      `UPDATE advertisement_distributions SET status = 'sent', message_id = COALESCE(?, message_id),
              recipient_id = COALESCE(?, recipient_id), sent_at = COALESCE(sent_at, ?),
              delivered_at = NULL, read_at = NULL, error = '', updated_at = ?
        WHERE id = ? AND status = 'failed'`,
      [
        input.destination.messageId || null,
        input.destination.recipientId || null,
        now,
        now,
        existing.id,
      ],
    );
    if (input.destination.type === 'recipient') {
      await markRecipientAdvertisement(
        row.advertisement_id,
        input.destination.recipientId,
        now,
      );
      // Only a previously-failed row becoming sent is a new delivery; a
      // duplicate report must not inflate the participant's history.
      if (existing.status === 'failed') {
        await markParticipantAdvertisement(input.destination.address, row.advertisement_id).catch(
          () => undefined,
        );
      }
    }
    return { ok: true, duplicate: existing.status !== 'failed' };
  }

  await run(
    `INSERT INTO advertisement_distributions
      (id, submission_id, advertisement_id, destination_type, destination_address, recipient_id,
       status, message_id, error, sent_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'sent', ?, '', ?, ?, ?)`,
    [
      newId(),
      input.id,
      row.advertisement_id,
      input.destination.type,
      input.destination.address || '',
      input.destination.recipientId || null,
      input.destination.messageId || null,
      now,
      now,
      now,
    ],
  );
  if (input.destination.type === 'recipient') {
    await markRecipientAdvertisement(row.advertisement_id, input.destination.recipientId, now);
    await markParticipantAdvertisement(input.destination.address, row.advertisement_id).catch(
      () => undefined,
    );
  }
  if (input.destination.type === 'group' && input.destination.address) {
    await run(
      `UPDATE whatsapp_broadcast_groups
          SET last_posted_at = ?, updated_at = ?
        WHERE whatsapp_group_id = ?`,
      [now, now, input.destination.address],
    ).catch(() => undefined);
  }
  return { ok: true, duplicate: false };
}

/** Applies genuine WhatsApp delivery/read receipts by message id. */
export async function applyDeliveryReceipts(
  receipts: Array<{ messageId: string; status: 'delivered' | 'read' }>,
) {
  const now = isoNow();
  let updated = 0;
  for (const receipt of receipts) {
    const rows = await all<{ id: string; status: string }>(
      'SELECT id, status FROM advertisement_distributions WHERE message_id = ?',
      [receipt.messageId],
    );
    for (const row of rows) {
      if (receipt.status === 'read') {
        await run(
          `UPDATE advertisement_distributions
              SET status = 'read', delivered_at = COALESCE(delivered_at, ?),
                  read_at = COALESCE(read_at, ?), updated_at = ?
            WHERE id = ?`,
          [now, now, now, row.id],
        );
      } else if (row.status !== 'read') {
        await run(
          `UPDATE advertisement_distributions
              SET status = 'delivered', delivered_at = COALESCE(delivered_at, ?), updated_at = ?
            WHERE id = ?`,
          [now, now, row.id],
        );
      }
      updated += 1;
    }
  }
  return { updated };
}

export async function heartbeatSubmission(id: string, workerId: string) {
  const result = await run(
    `UPDATE advertisement_submissions SET lease_expires_at = ?, updated_at = ?
      WHERE id = ? AND status = 'processing' AND lease_owner = ?`,
    [leaseTimestamp(), isoNow(), id, workerId],
  );
  if (result.rowsAffected === 0) throw new ApiError(409, 'This submission is no longer leased to the service.');
  // Tell the service to stop the current batch when the advertiser paused the
  // advertisement mid-run. The submission stays pending for a later resume.
  const paused = await one<{ paused_at: string | null }>(
    `SELECT a.paused_at FROM advertisement_submissions s
       JOIN advertisements a ON a.id = s.advertisement_id WHERE s.id = ?`,
    [id],
  );
  return { ok: true, paused: Boolean(paused?.paused_at) };
}

function sanitizeSummary(summary: DistributionSummary | undefined): DistributionSummary {
  const destinations: DistributionDestinationResult[] = Array.isArray(summary?.destinations)
    ? summary!.destinations.slice(0, 500).map((destination) => ({
        address: String(destination.address || '').slice(0, 200),
        type: destination.type === 'group' || destination.type === 'status' ? destination.type : 'recipient',
        status: destination.status === 'sent' || destination.status === 'delivered' || destination.status === 'read' || destination.status === 'skipped' ? destination.status : 'failed',
        messageId: destination.messageId ? String(destination.messageId).slice(0, 200) : undefined,
        error: destination.error ? String(destination.error).slice(0, 500) : undefined,
        recipientId: destination.recipientId ? String(destination.recipientId).slice(0, 80) : undefined,
      }))
    : [];
  return {
    total: Number(summary?.total) || destinations.length,
    sent: Number(summary?.sent) || destinations.filter((item) => item.status === 'sent').length,
    delivered: Number(summary?.delivered) || destinations.filter((item) => item.status === 'delivered').length,
    read: Number(summary?.read) || destinations.filter((item) => item.status === 'read').length,
    // Status views are only ever the number the service actually observed.
    // Sending to a Status audience is not the same as a recipient viewing it.
    statusViews: Number(summary?.statusViews) || 0,
    target: Number(summary?.target) || 0,
    uniqueReached: Number(summary?.uniqueReached) || 0,
    shortfall: Number(summary?.shortfall) || 0,
    failed: Number(summary?.failed) || destinations.filter((item) => item.status === 'failed').length,
    skipped: Number(summary?.skipped) || destinations.filter((item) => item.status === 'skipped').length,
    destinations,
  };
}

/**
 * Per-destination delivery records power the customer-facing performance
 * numbers. Rows are rewritten from the reported summary so a retried result
 * cannot duplicate them.
 */
const DELIVERY_STRENGTH: Record<string, number> = {
  failed: 0,
  skipped: 0,
  sent: 1,
  delivered: 2,
  read: 3,
};

/**
 * Per-destination delivery history. Rows written as each destination succeeded
 * are updated in place — never deleted — so a retried result or a skipped
 * duplicate cannot erase a genuine send, delivery or read receipt.
 */
async function persistDistributionRecords(input: {
  submissionId: string;
  advertisementId: string;
  summary: DistributionSummary;
  now: string;
}) {
  for (const destination of input.summary.destinations || []) {
    const address = destination.address || '';
    const existing = await one<{ id: string; status: string }>(
      `SELECT id, status FROM advertisement_distributions
        WHERE submission_id = ? AND destination_type = ? AND destination_address = ?
        ORDER BY created_at ASC LIMIT 1`,
      [input.submissionId, destination.type, address],
    );

    const incoming = destination.status;
    const best =
      existing && (DELIVERY_STRENGTH[existing.status] || 0) > (DELIVERY_STRENGTH[incoming] || 0)
        ? existing.status
        : incoming;
    const sentAt = best === 'failed' || best === 'skipped' ? null : input.now;
    const deliveredAt = best === 'delivered' || best === 'read' ? input.now : null;
    const readAt = best === 'read' ? input.now : null;

    if (existing) {
      await run(
        `UPDATE advertisement_distributions
            SET status = ?, message_id = COALESCE(?, message_id),
                recipient_id = COALESCE(?, recipient_id), error = ?,
                sent_at = COALESCE(sent_at, ?), delivered_at = COALESCE(delivered_at, ?),
                read_at = COALESCE(read_at, ?), updated_at = ?
          WHERE id = ?`,
        [
          best,
          destination.messageId || null,
          destination.recipientId || null,
          (destination.error || '').slice(0, 500),
          sentAt,
          deliveredAt,
          readAt,
          input.now,
          existing.id,
        ],
      );
      continue;
    }

    await run(
      `INSERT INTO advertisement_distributions
        (id, submission_id, advertisement_id, destination_type, destination_address, recipient_id,
         status, message_id, error, sent_at, delivered_at, read_at, viewed_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(),
        input.submissionId,
        input.advertisementId,
        destination.type,
        address,
        destination.recipientId || null,
        best,
        destination.messageId || null,
        (destination.error || '').slice(0, 500),
        sentAt,
        deliveredAt,
        readAt,
        null,
        input.now,
        input.now,
      ],
    );
  }
}

function summaryKey(type: string, address: string) {
  return `${type}:${address}`;
}

const STATUS_STRENGTH: Record<string, number> = {
  failed: 0,
  skipped: 1,
  sent: 2,
  delivered: 3,
  read: 4,
};

/**
 * Builds the customer-facing summary from the delivery rows, not from the
 * latest batch. A campaign distributed in several batches therefore shows
 * cumulative progress and cannot "lose" earlier sends between runs.
 */
async function recomputeSummary(input: {
  submissionId: string;
  advertisementId: string;
}) {
  const rows = await all<{
    destination_type: 'recipient' | 'group' | 'status';
    destination_address: string;
    status: string;
    message_id: string | null;
    error: string;
    created_at: string;
    viewed_at: string | null;
  }>(
    `SELECT destination_type, destination_address, status, message_id, error, created_at, viewed_at
       FROM advertisement_distributions WHERE submission_id = ? ORDER BY created_at ASC`,
    [input.submissionId],
  );

  const best = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const key = summaryKey(row.destination_type, row.destination_address);
    const current = best.get(key);
    if (!current || (STATUS_STRENGTH[row.status] || 0) >= (STATUS_STRENGTH[current.status] || 0)) {
      best.set(key, row);
    }
  }

  const values = [...best.values()];
  const succeeded = values.filter((row) => ['sent', 'delivered', 'read'].includes(row.status));
  const reached = new Set(
    succeeded.filter((row) => row.destination_type === 'recipient').map((row) => row.destination_address),
  );
  const order = await one<{ target_reach: number | null }>(
    'SELECT target_reach FROM advertisement_orders WHERE advertisement_id = ?',
    [input.advertisementId],
  );
  const target = Number(order?.target_reach) || 0;

  const destinations: DistributionDestinationResult[] = values
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 500)
    .map((row) => ({
      address: row.destination_address,
      type: row.destination_type,
      status: row.status as DistributionDestinationResult['status'],
      messageId: row.message_id || undefined,
      error: row.error || undefined,
    }));

  return {
    summary: {
      total: values.length,
      sent: succeeded.length,
      delivered: values.filter((row) => ['delivered', 'read'].includes(row.status)).length,
      read: values.filter((row) => row.status === 'read').length,
      statusViews: values.filter((row) => row.viewed_at).length,
      target,
      uniqueReached: reached.size,
      shortfall: target > 0 ? Math.max(0, target - reached.size) : 0,
      failed: values.filter((row) => row.status === 'failed').length,
      skipped: values.filter((row) => row.status === 'skipped').length,
      destinations,
    } satisfies DistributionSummary,
    reachedAddresses: [...reached],
  };
}

export async function recordSubmissionResult(input: {
  id: string;
  workerId: string;
  outcome: 'published' | 'failed' | 'deferred';
  summary?: DistributionSummary;
  error?: string;
  deferSeconds?: number;
}) {
  const row = await one<SubmissionRow>('SELECT * FROM advertisement_submissions WHERE id = ?', [input.id]);
  if (!row) throw new ApiError(404, 'Submission not found.');
  if (row.status !== 'processing') throw new ApiError(409, `Submission is ${row.status}, not processing.`);
  if (row.lease_owner && row.lease_owner !== input.workerId) {
    throw new ApiError(409, 'This submission is leased to another worker.');
  }

  const now = isoNow();
  const batchSummary = sanitizeSummary(input.summary);
  const order = await one<{
    id: string;
    ends_at: string | null;
    target_reach: number | null;
    daily_delivery_allowance: number | null;
  }>(
    `SELECT id, ends_at, target_reach, daily_delivery_allowance
       FROM advertisement_orders WHERE advertisement_id = ?`,
    [row.advertisement_id],
  );
  const error = String(input.error || '').slice(0, 2000);
  const attempts = Number(row.attempts) || 0;

  // Batch outcomes still contain failed/skipped rows, which belong in the
  // audit history. Successful rows were already written by /sent.
  await persistDistributionRecords({
    submissionId: input.id,
    advertisementId: row.advertisement_id,
    summary: batchSummary,
    now,
  }).catch(() => undefined);
  const cumulative = await recomputeSummary({
    submissionId: input.id,
    advertisementId: row.advertisement_id,
  });
  const summary = cumulative.summary;

  const targetMet = Number(summary.target) > 0 && Number(summary.uniqueReached) >= Number(summary.target);
  const campaignExpired = Boolean(order?.ends_at && Date.parse(order.ends_at) <= Date.now());
  const published = input.outcome === 'published' || targetMet || campaignExpired;
  const deferred = input.outcome === 'deferred' && !published;

  // Record the batch in the campaign timeline. updateSummary is cumulative,
  // so this event uses the batch's own reported counts.
  if ((batchSummary.total || 0) > 0 && (input.summary?.destinations?.length || 0) > 0) {
    const batchId = newId();
    await recordCampaignEvent({
      advertisementId: row.advertisement_id,
      eventType: batchSummary.failed && !batchSummary.sent ? 'batch_failed' : 'batch_sent',
      eventKey: `batch:${batchId}`,
      batchId,
      channel: 'recipient',
      metadata: {
        sent: Number(batchSummary.sent) || 0,
        delivered: Number(batchSummary.delivered) || 0,
        read: Number(batchSummary.read) || 0,
        failed: Number(batchSummary.failed) || 0,
        skipped: Number(batchSummary.skipped) || 0,
        total: Number(batchSummary.total) || 0,
        uniqueReached: Number(summary.uniqueReached) || 0,
        target: Number(summary.target) || 0,
        error,
      },
      at: now,
    }).catch(() => undefined);
  }

  if (deferred) {
    const seconds = Math.min(86_400, Math.max(15, Math.trunc(Number(input.deferSeconds) || 60)));
    const sentToday = await sentTodayForAdvertisement(row.advertisement_id);
    const dailyQuota = calculateDailyQuota({
      target: Number(summary.target) || 0,
      reached: Number(summary.uniqueReached) || 0,
      endsAt: order?.ends_at || null,
      allowance: Number(order?.daily_delivery_allowance) || undefined,
    });
    // The day's slice may be complete, or there may be eligible recipients
    // waiting for the next short batch interval. In both cases the next run is
    // explicit, so a large campaign never empties its target in one go.
    const quotaSpent = dailyQuota > 0 && sentToday >= dailyQuota;
    const available = (quotaSpent ? nextUtcMidnight() : new Date(Date.now() + seconds * 1000)).toISOString();
    await run(
      `UPDATE advertisement_submissions
          SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL,
              available_at = ?, distribution_summary = ?, last_error = ?, updated_at = ?,
              attempts = MAX(0, attempts - 1)
        WHERE id = ? AND status = 'processing'`,
      [
        available,
        JSON.stringify(summary),
        quotaSpent
          ? 'Daily campaign slice delivered; the next batch is scheduled for the next UTC day.'
          : 'Waiting for eligible recipients in the next distribution batch.',
        now,
        input.id,
      ],
    );
    const hadDestinations = Number(input.summary?.destinations?.length || 0) > 0;
    if (quotaSpent || Number(batchSummary.sent) > 0 || hadDestinations) {
      await recordCampaignEvent({
        advertisementId: row.advertisement_id,
        eventType: 'batch_scheduled',
        eventKey: `batch_scheduled:${input.id}:${available}`,
        metadata: {
          availableAt: available,
          sentToday,
          dailyQuota,
          reason: quotaSpent
            ? 'daily_quota'
            : Number(batchSummary.sent) > 0
              ? 'batch_interval'
              : 'no_successful_sends',
        },
        at: now,
      }).catch(() => undefined);
    }
    return { status: 'pending' as const, retryAt: available };
  }

  if (!published && attempts < Number(row.max_attempts)) {
    const backoffMinutes = Math.min(30, 2 ** Math.max(0, attempts - 1));
    const available = new Date(Date.now() + backoffMinutes * 60 * 1000).toISOString();
    await run(
      `UPDATE advertisement_submissions
          SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL,
              available_at = ?, distribution_summary = ?, last_error = ?, updated_at = ?
        WHERE id = ? AND status = 'processing'`,
      [available, JSON.stringify(summary), error || 'Distribution failed; retrying.', now, input.id],
    );
    await createNotification(row.owner_id, {
      title: 'Advertisement distribution will retry',
      body: `Attempt ${attempts} did not complete: ${error || 'the WhatsApp service reported a failure'}. Quick Ads will retry automatically.`,
      kind: 'system',
    }).catch(() => undefined);
    return { status: 'pending' as const, retryAt: available };
  }

  await run(
    `UPDATE advertisement_submissions
        SET status = ?, lease_owner = NULL, lease_expires_at = NULL, completed_at = ?,
            distribution_summary = ?, last_error = ?, updated_at = ?
      WHERE id = ? AND status = 'processing'`,
    [published ? 'published' : 'failed', now, JSON.stringify(summary), error, now, input.id],
  );

  if (order) {
    const campaignStatus = campaignExpired && !targetMet ? 'expired' : published ? 'completed' : 'failed';
    await run(
      'UPDATE advertisement_orders SET campaign_status = ?, updated_at = ? WHERE id = ?',
      [campaignStatus, now, order.id],
    );
    await recordCampaignEvent({
      advertisementId: row.advertisement_id,
      eventType:
        campaignStatus === 'expired'
          ? 'campaign_expired'
          : campaignStatus === 'completed'
            ? 'campaign_completed'
            : 'campaign_failed',
      eventKey: `campaign_end:${order.id}:${campaignStatus}`,
      metadata: {
        uniqueReached: Number(summary.uniqueReached) || 0,
        target: Number(summary.target) || 0,
        shortfall: Number(summary.shortfall) || 0,
        reason: error,
      },
      at: now,
    }).catch(() => undefined);
  }

  if (published) {
    await run(
      `UPDATE advertisements SET status = 'active', published_at = COALESCE(published_at, ?),
              archived_at = NULL, updated_at = ? WHERE id = ?`,
      [now, now, row.advertisement_id],
    );
    await markAudienceAdvertisement(row.advertisement_id, cumulative.reachedAddresses).catch(
      () => undefined,
    );
  }

  await createNotification(row.owner_id, {
    title: published ? 'Advertisement published' : 'Advertisement could not be distributed',
    body: published
      ? `Your advertisement was sent to ${summary.sent || 0} destination${summary.sent === 1 ? '' : 's'} and reached ${summary.uniqueReached || 0} unique recipient${summary.uniqueReached === 1 ? '' : 's'}${summary.shortfall ? ` (${summary.shortfall} below the package target)` : ''}.`
      : `After ${attempts} attempt${attempts === 1 ? '' : 's'}, distribution stopped: ${error || 'no destination accepted the message'}.`,
    kind: 'system',
  }).catch(() => undefined);

  return { status: published ? ('published' as const) : ('failed' as const), retryAt: null };
}

export async function requeueSubmission(id: string) {
  const row = await one<SubmissionRow>('SELECT * FROM advertisement_submissions WHERE id = ?', [id]);
  if (!row) throw new ApiError(404, 'Submission not found.');
  if (!['failed', 'cancelled'].includes(row.status)) {
    throw new ApiError(409, 'Only failed or cancelled submissions can be requeued.');
  }
  const now = isoNow();
  await run(
    `UPDATE advertisement_submissions
        SET status = 'pending', attempts = 0, available_at = ?, lease_owner = NULL,
            lease_expires_at = NULL, completed_at = NULL, last_error = '', updated_at = ?
      WHERE id = ?`,
    [now, now, id],
  );
  return { ok: true };
}

export async function submissionStats() {
  const counts = await one<Record<string, unknown>>(
    `SELECT COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
      COALESCE(SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END), 0) AS processing,
      COALESCE(SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END), 0) AS published,
      COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
      COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled
     FROM advertisement_submissions`,
  );
  const recent = await all<{
    id: string;
    title: string;
    status: SubmissionStatus;
    attempts: number;
    last_error: string;
    submitted_at: string;
    completed_at: string | null;
  }>(
    `SELECT s.id, a.title, s.status, s.attempts, s.last_error, s.submitted_at, s.completed_at
       FROM advertisement_submissions s JOIN advertisements a ON a.id = s.advertisement_id
      ORDER BY s.submitted_at DESC LIMIT 10`,
  );
  return {
    counts: {
      total: Number(counts?.total) || 0,
      pending: Number(counts?.pending) || 0,
      processing: Number(counts?.processing) || 0,
      published: Number(counts?.published) || 0,
      failed: Number(counts?.failed) || 0,
      cancelled: Number(counts?.cancelled) || 0,
    },
    recent: recent.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      attempts: Number(row.attempts) || 0,
      lastError: row.last_error,
      submittedAt: row.submitted_at,
      completedAt: row.completed_at,
    })),
  };
}

export async function submissionStatusForAd(advertisementId: string) {
  return one<SubmissionRow>('SELECT * FROM advertisement_submissions WHERE advertisement_id = ?', [
    advertisementId,
  ]);
}
