import 'server-only';

import { ApiError } from '@/lib/api';
import { all, batch, isoNow, newId, one, run } from '@/lib/db/client';
import { createNotification } from '@/lib/db/notifications';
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
  contact_phone: string;
  website_url: string;
  instagram_url: string;
  facebook_url: string;
  other_social_url: string;
  media_key: string | null;
  media_type: 'image' | 'video' | null;
  mime_type: string | null;
};

export type SubmissionPayload = {
  submissionId: string;
  advertisementId: string;
  ownerId: string;
  status: SubmissionStatus;
  attempts: number;
  title: string;
  message: string;
  contactPhone: string;
  websiteUrl: string;
  instagramUrl: string;
  facebookUrl: string;
  otherSocialUrl: string;
  submittedAt: string;
  media: { url: string; type: 'image' | 'video'; mimeType: string } | null;
};

export type DistributionDestinationResult = {
  address: string;
  type: 'recipient' | 'group' | 'status';
  status: 'sent' | 'delivered' | 'read' | 'failed' | 'skipped';
  messageId?: string;
  error?: string;
};

export type DistributionSummary = {
  total?: number;
  sent?: number;
  delivered?: number;
  read?: number;
  statusViews?: number;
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
  await releaseExpiredLeases(now);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const candidate = await one<{ id: string }>(
      `SELECT id FROM advertisement_submissions
        WHERE status = 'pending' AND attempts < max_attempts
          AND (available_at IS NULL OR available_at <= ?)
        ORDER BY submitted_at ASC LIMIT 1`,
      [now],
    );
    if (!candidate) return null;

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
    `SELECT s.*, a.title, a.description, a.contact_phone, a.website_url,
            a.instagram_url, a.facebook_url, a.other_social_url,
            m.object_key AS media_key, m.kind AS media_type, m.mime_type
       FROM advertisement_submissions s
       JOIN advertisements a ON a.id = s.advertisement_id
       LEFT JOIN advertisement_media m ON m.id = (
         SELECT id FROM advertisement_media WHERE advertisement_id = a.id
         ORDER BY sort_order ASC LIMIT 1
       )
      WHERE s.id = ?`,
    [id],
  );
  if (!row) throw new ApiError(404, 'Submission not found.');

  return {
    submissionId: row.id,
    advertisementId: row.advertisement_id,
    ownerId: row.owner_id,
    status: row.status,
    attempts: Number(row.attempts) || 0,
    title: row.title,
    message: row.description,
    contactPhone: row.contact_phone,
    websiteUrl: row.website_url,
    instagramUrl: row.instagram_url,
    facebookUrl: row.facebook_url,
    otherSocialUrl: row.other_social_url,
    submittedAt: row.submitted_at,
    media: row.media_key
      ? {
          url: await signedDownloadUrl(row.media_key),
          type: row.media_type === 'video' ? 'video' : 'image',
          mimeType: row.mime_type || (row.media_type === 'video' ? 'video/mp4' : 'image/jpeg'),
        }
      : null,
  };
}

export async function heartbeatSubmission(id: string, workerId: string) {
  const result = await run(
    `UPDATE advertisement_submissions SET lease_expires_at = ?, updated_at = ?
      WHERE id = ? AND status = 'processing' AND lease_owner = ?`,
    [leaseTimestamp(), isoNow(), id, workerId],
  );
  if (result.rowsAffected === 0) throw new ApiError(409, 'This submission is no longer leased to the service.');
  return { ok: true };
}

function sanitizeSummary(summary: DistributionSummary | undefined): DistributionSummary {
  const destinations: DistributionDestinationResult[] = Array.isArray(summary?.destinations)
    ? summary!.destinations.slice(0, 500).map((destination) => ({
        address: String(destination.address || '').slice(0, 200),
        type: destination.type === 'group' || destination.type === 'status' ? destination.type : 'recipient',
        status: destination.status === 'sent' || destination.status === 'delivered' || destination.status === 'read' || destination.status === 'skipped' ? destination.status : 'failed',
        messageId: destination.messageId ? String(destination.messageId).slice(0, 200) : undefined,
        error: destination.error ? String(destination.error).slice(0, 500) : undefined,
      }))
    : [];
  return {
    total: Number(summary?.total) || destinations.length,
    sent: Number(summary?.sent) || destinations.filter((item) => item.status === 'sent').length,
    delivered: Number(summary?.delivered) || destinations.filter((item) => item.status === 'delivered').length,
    read: Number(summary?.read) || destinations.filter((item) => item.status === 'read').length,
    statusViews:
      Number(summary?.statusViews) ||
      destinations.filter((item) => item.type === 'status' && item.status !== 'failed' && item.status !== 'skipped').length,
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
async function persistDistributionRecords(input: {
  submissionId: string;
  advertisementId: string;
  summary: DistributionSummary;
  now: string;
}) {
  const destinations = input.summary.destinations || [];
  const delivered = (status: string) => status === 'delivered' || status === 'read';
  await batch([
    { sql: 'DELETE FROM advertisement_distributions WHERE submission_id = ?', args: [input.submissionId] },
    ...destinations.map((destination) => ({
      sql: `INSERT INTO advertisement_distributions
        (id, submission_id, advertisement_id, destination_type, destination_address, status,
         message_id, error, sent_at, delivered_at, read_at, viewed_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        newId(),
        input.submissionId,
        input.advertisementId,
        destination.type,
        destination.address || '',
        destination.status,
        destination.messageId || null,
        (destination.error || '').slice(0, 500),
        destination.status === 'failed' || destination.status === 'skipped' ? null : input.now,
        delivered(destination.status) ? input.now : null,
        destination.status === 'read' ? input.now : null,
        destination.type === 'status' && destination.status !== 'failed' && destination.status !== 'skipped'
          ? input.now
          : null,
        input.now,
        input.now,
      ],
    })),
  ]);
}

export async function recordSubmissionResult(input: {
  id: string;
  workerId: string;
  outcome: 'published' | 'failed';
  summary?: DistributionSummary;
  error?: string;
}) {
  const row = await one<SubmissionRow>('SELECT * FROM advertisement_submissions WHERE id = ?', [input.id]);
  if (!row) throw new ApiError(404, 'Submission not found.');
  if (row.status !== 'processing') throw new ApiError(409, `Submission is ${row.status}, not processing.`);
  if (row.lease_owner && row.lease_owner !== input.workerId) {
    throw new ApiError(409, 'This submission is leased to another worker.');
  }

  const now = isoNow();
  const summary = sanitizeSummary(input.summary);
  const published = input.outcome === 'published';
  const error = String(input.error || '').slice(0, 2000);
  const attempts = Number(row.attempts) || 0;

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

  await persistDistributionRecords({
    submissionId: input.id,
    advertisementId: row.advertisement_id,
    summary,
    now,
  }).catch(() => undefined);

  if (published) {
    await run(
      `UPDATE advertisements SET status = 'active', published_at = COALESCE(published_at, ?),
              archived_at = NULL, updated_at = ? WHERE id = ?`,
      [now, now, row.advertisement_id],
    );
  }

  await createNotification(row.owner_id, {
    title: published ? 'Advertisement published' : 'Advertisement could not be distributed',
    body: published
      ? `Your advertisement was sent to ${summary.sent || 0} destination${summary.sent === 1 ? '' : 's'}.`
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
