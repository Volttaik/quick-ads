import 'server-only';

import { all, isoNow, newId, one, run } from '@/lib/db/client';
import { runSmsDispatch } from '@/lib/db/submissions';

/**
 * Continuous campaign delivery.
 *
 * Every campaign is delivered in batches of at most 100 eligible recipients,
 * with one batch per campaign every 60 seconds. The first batch starts as soon
 * as a verified payment creates the queue row; each worker execution claims a
 * single batch per campaign, records it in Turso and leaves the next batch due
 * a minute later.
 *
 * Nothing here depends on a browser: the queue, the batch counter and the next
 * batch window all live in the database, so a terminated function, a duplicate
 * invocation or a deployment restart resumes from the same point.
 */

/** Maximum recipients submitted in one campaign batch. */
export const SMS_BATCH_SIZE = 100;

/** Target spacing between two batches of the same campaign. */
export const SMS_BATCH_INTERVAL_MS = 60_000;

/** How long one campaign's batch lease is held while it is being processed. */
const BATCH_LEASE_MS = 5 * 60_000;

export type BatchWorkerResult = {
  ok: boolean;
  reason?: string;
  /** Recipients claimed and submitted to the provider in this execution. */
  processed: number;
  sent: number;
  failed: number;
  /** Campaigns that were given a batch in this execution. */
  campaigns: number;
  batches: number;
  /** True when at least one campaign still has work for a later execution. */
  more: boolean;
  /** Earliest time the next execution should run. */
  nextBatchAt: string | null;
};

type DueCampaign = {
  submission_id: string;
  advertisement_id: string;
  available_at: string | null;
};

/**
 * Campaigns whose next batch is due now, oldest window first so a busy account
 * cannot starve the others: fairness comes from ordering on `available_at`,
 * not from a per-campaign schedule.
 */
async function dueCampaigns(now: string, limit: number): Promise<DueCampaign[]> {
  return all<DueCampaign>(
    `SELECT s.id AS submission_id, s.advertisement_id, s.available_at
       FROM advertisement_submissions s
       JOIN advertisement_orders o ON o.advertisement_id = s.advertisement_id
       JOIN advertisements a ON a.id = s.advertisement_id
      WHERE s.status IN ('pending', 'processing')
        AND (s.available_at IS NULL OR s.available_at <= ?)
        AND o.status = 'successful'
        AND (o.starts_at IS NULL OR o.starts_at <= ?)
        AND (o.ends_at IS NULL OR o.ends_at > ?)
        AND a.paused_at IS NULL AND a.archived_at IS NULL
      ORDER BY COALESCE(s.available_at, s.submitted_at) ASC, s.submitted_at ASC
      LIMIT ?`,
    [now, now, now, Math.max(1, Math.min(50, limit))],
  );
}

/**
 * Claims the campaign's next batch slot. The conditional UPDATE is the
 * concurrency guard: two worker executions (or a retried invocation) can race,
 * but only one moves `lease_expires_at` and receives a row count of 1.
 */
async function claimCampaignLease(submissionId: string): Promise<string | null> {
  const now = isoNow();
  const leaseOwner = newId();
  const claim = await run(
    `UPDATE advertisement_submissions
        SET status = 'processing',
            processing_started_at = COALESCE(processing_started_at, ?),
            lease_owner = ?, lease_expires_at = ?, updated_at = ?
      WHERE id = ? AND status IN ('pending', 'processing')
        AND (available_at IS NULL OR available_at <= ?)
        AND (lease_expires_at IS NULL OR lease_expires_at <= ?)`,
    [
      now,
      leaseOwner,
      new Date(Date.now() + BATCH_LEASE_MS).toISOString(),
      now,
      submissionId,
      now,
      now,
    ],
  );
  return Number(claim.rowsAffected) === 1 ? leaseOwner : null;
}

/**
 * Records the batch and opens the next 60-second window. It never shortens an
 * existing window, so a dispatch that already deferred the campaign (provider
 * balance, rate limit) keeps its later time.
 */
async function closeBatch(input: {
  submissionId: string;
  nextBatchAt?: string | null;
}): Promise<void> {
  const now = isoNow();
  const earliest = new Date(Date.now() + SMS_BATCH_INTERVAL_MS).toISOString();
  const next = input.nextBatchAt && Date.parse(input.nextBatchAt) > Date.parse(earliest)
    ? input.nextBatchAt
    : earliest;
  await run(
    `UPDATE advertisement_submissions
        SET batch_number = batch_number + 1,
            last_batch_at = ?,
            available_at = CASE
              WHEN available_at IS NULL OR available_at < ? THEN ? ELSE available_at END,
            lease_owner = NULL, lease_expires_at = NULL, updated_at = ?
      WHERE id = ?
        AND status IN ('pending', 'processing', 'published', 'failed')`,
    // A campaign that reaches its target inside this batch is finalized to
    // `published` by the dispatch, so the counter must still record the batch
    // that just ran. Re-picking is impossible: only pending/processing rows
    // are ever due.
    [now, next, next, now, input.submissionId],
  );
}

/** Campaigns that still have a paid, unexpired place in the queue. */
async function outstandingWork(now: string) {
  const row = await one<{ total: number; next_at: string | null }>(
    `SELECT COUNT(*) AS total, MIN(s.available_at) AS next_at
       FROM advertisement_submissions s
       JOIN advertisement_orders o ON o.advertisement_id = s.advertisement_id
       JOIN advertisements a ON a.id = s.advertisement_id
      WHERE s.status IN ('pending', 'processing')
        AND o.status = 'successful'
        AND (o.ends_at IS NULL OR o.ends_at > ?)
        AND a.paused_at IS NULL AND a.archived_at IS NULL`,
    [now],
  );
  return { total: Number(row?.total) || 0, nextAt: row?.next_at || null };
}

/**
 * One bounded worker execution. It never loops forever: it stops on the time
 * budget, on provider capacity, or when every due campaign has had its batch.
 */
export async function runBatchWorker(
  options: { timeBudgetMs?: number; callbackUrl?: string } = {},
): Promise<BatchWorkerResult> {
  const startedAt = Date.now();
  const budget = Math.max(5_000, Math.trunc(options.timeBudgetMs || 45_000));
  const now = isoNow();

  const due = await dueCampaigns(now, 25);
  let processed = 0;
  let sent = 0;
  let failed = 0;
  let campaigns = 0;
  let batches = 0;
  let reason = '';

  for (const campaign of due) {
    const remaining = budget - (Date.now() - startedAt);
    if (remaining < 2_000) break;

    // One worker owns this campaign for this window.
    const lease = await claimCampaignLease(campaign.submission_id);
    if (!lease) continue;

    campaigns += 1;
    try {
      const result = await runSmsDispatch({
        advertisementId: campaign.advertisement_id,
        maxMessages: SMS_BATCH_SIZE,
        maxBatches: 4,
        timeBudgetMs: remaining,
        callbackUrl: options.callbackUrl,
      });
      processed += result.processed;
      sent += result.sent;
      failed += result.failed;
      if (result.batches > 0) batches += 1;
      if (!result.ok) reason = result.reason || 'provider_unavailable';
    } catch {
      // A failed batch stays durable in Turso; the next execution retries it
      // through the normal queue instead of losing progress.
      reason = reason || 'batch_failed';
    } finally {
      await closeBatch({ submissionId: campaign.submission_id }).catch(() => undefined);
    }
  }

  const outstanding = await outstandingWork(new Date().toISOString());
  return {
    ok: !reason,
    ...(reason ? { reason } : {}),
    processed,
    sent,
    failed,
    campaigns,
    batches,
    more: outstanding.total > 0,
    nextBatchAt: outstanding.nextAt,
  };
}
