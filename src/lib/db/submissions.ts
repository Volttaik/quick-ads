import 'server-only';

import { ApiError } from '@/lib/api';
import { all, isoNow, one, run } from '@/lib/db/client';
import { createNotification } from '@/lib/db/notifications';
import { recordCampaignEvent, calculateDailyQuota, utcDayStart, utcDayKey } from '@/lib/db/campaigns';
import { getSmsSettings } from '@/lib/db/sms-settings';
import { getSmsProvider, SmsProviderError } from '@/lib/sms/provider';
import { classifyDeliveryStatus } from '@/lib/sms/bulksms';
import { composeAdvertisementSms, prepareSmsText } from '@/lib/sms/segments';
import {
  advanceAdvertiserPreview,
  ensureAdvertiserPreview,
  recoverStaleAdvertiserPreviews,
} from '@/lib/db/preview-sms';
import { planCampaignRecipients, selectPlannedRecipients } from '@/lib/db/campaign-audience';
import { displayPhone } from '@/lib/sms/phone';
import { publicAdvertisementUrl } from '@/lib/public-url';
import type { SubmissionStatus, SubmissionSummary } from '@/lib/types';

const STALE_SUBMITTING_MINUTES = 10;
const RETRY_BASE_MINUTES = 5;
const MAX_RETRY_MINUTES = 120;
/**
 * How long a campaign waits when recipients it still owes a message are
 * blocked by their frequency window. The queue is not finished in that case,
 * so the campaign stays open and is retried instead of being finalized.
 */
const RECIPIENT_HOLD_MS = 15 * 60_000;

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

export type CampaignWorkRow = {
  submission_id: string;
  advertisement_id: string;
  owner_id: string;
  submission_status: SubmissionStatus;
  attempts: number;
  max_attempts: number;
  title: string;
  description: string;
  sms_message: string;
  business_name: string;
  website_url: string;
  contact_phone: string;
  slug: string | null;
  username: string | null;
  paused_at: string | null;
  archived_at: string | null;
  order_id: string;
  amount_kobo: number;
  target_reach: number;
  ends_at: string | null;
  starts_at: string | null;
  daily_delivery_allowance: number;
  estimated_pages: number;
  free_ad_standing_id: string | null;
};

export type DistributionSummary = SubmissionSummary & {
  pending?: number;
  unknown?: number;
  pages?: number;
  costKobo?: number;
  deliveryRate?: number;
};

/** Statement used by advertisement creation so an ad can never exist without its queue row. */
export function submissionInsertStatement(
  advertisementId: string,
  ownerId: string,
  now: string,
): { sql: string; args: string[] } {
  return {
    sql: `INSERT INTO advertisement_submissions
      (id, advertisement_id, owner_id, status, submitted_at, available_at, created_at, updated_at)
      VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)`,
    args: [crypto.randomUUID(), advertisementId, ownerId, now, now, now, now],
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

function smsBody(row: CampaignWorkRow, senderId: string) {
  return composeAdvertisementSms({
    businessName: row.business_name,
    adUrl: publicAdvertisementUrl({
      id: row.advertisement_id,
      username: row.username,
      slug: row.slug,
    }),
    websiteUrl: row.website_url,
    smsMessage: row.sms_message,
    senderId,
  });
}

/**
 * Campaign pricing preview. This never changes the catalogue price; it shows
 * the provider cost of the pages the copy will actually consume.
 */
export function estimateCampaign(input: {
  businessName?: string;
  adUrl: string;
  websiteUrl?: string;
  smsMessage?: string;
  recipients: number;
  priceKobo: number;
  costPerPageKobo: number;
}) {
  const prepared = prepareSmsText(
    composeAdvertisementSms({
      businessName: input.businessName,
      adUrl: input.adUrl,
      websiteUrl: input.websiteUrl,
      smsMessage: input.smsMessage,
    }),
  );
  const recipients = Math.max(0, Math.trunc(input.recipients));
  const estimatedCostKobo = recipients * prepared.segments.pages * input.costPerPageKobo;
  return {
    body: prepared.text,
    encoding: prepared.segments.encoding,
    characters: prepared.segments.length,
    pages: prepared.segments.pages,
    unicode: prepared.segments.unicode,
    remainingOnPage: prepared.segments.remaining,
    recipients,
    priceKobo: input.priceKobo,
    estimatedCostKobo,
    estimatedProfitKobo: input.priceKobo - estimatedCostKobo,
    marginPercent:
      input.priceKobo > 0
        ? Math.round(((input.priceKobo - estimatedCostKobo) / input.priceKobo) * 1000) / 10
        : 0,
  };
}

function customerReference(submissionId: string, phone: string) {
  return `qa_${submissionId.replace(/-/g, '').slice(0, 12)}_${phone}`;
}

function backoffIso(attempts: number) {
  const minutes = Math.min(MAX_RETRY_MINUTES, RETRY_BASE_MINUTES * 2 ** Math.max(0, attempts - 1));
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

/** Frees messages left in an unknown state by a crashed dispatcher. */
async function recoverStaleMessages(now: string) {
  const cutoff = new Date(Date.now() - STALE_SUBMITTING_MINUTES * 60_000).toISOString();
  // The provider may already have accepted this message. It is NOT retried
  // automatically, because a duplicate advertisement is worse than a gap that
  // the owner can see and requeue explicitly.
  await run(
    `UPDATE sms_messages
        SET status = 'unknown',
            provider_status = 'unknown',
            error = 'The provider outcome was unknown after a restart; the message was not retried to avoid a duplicate.',
            next_attempt_at = NULL,
            updated_at = ?
      WHERE status = 'submitting' AND COALESCE(last_attempt_at, created_at) < ?`,
    [now, cutoff],
  );
}

/** Releases old leases so a crashed run cannot block a campaign forever. */
async function releaseExpiredLeases(now: string) {
  await run(
    `UPDATE advertisement_submissions
        SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL, available_at = ?, updated_at = ?
      WHERE status = 'processing' AND lease_expires_at IS NOT NULL AND lease_expires_at < ?
        AND attempts < max_attempts`,
    [now, now, now],
  );
}

async function expireEndedCampaigns(now: string) {
  await run(
    `UPDATE advertisement_orders SET campaign_status = 'expired', updated_at = ?
      WHERE campaign_status = 'active' AND ends_at IS NOT NULL AND ends_at <= ?`,
    [now, now],
  );
}

function isUniqueBySubmission(submissionId: string) {
  return submissionId;
}

async function activeCampaigns(
  now: string,
  limit: number,
  advertisementId?: string,
): Promise<CampaignWorkRow[]> {
  return all<CampaignWorkRow>(
    `SELECT s.id AS submission_id, s.advertisement_id, s.owner_id,
            s.status AS submission_status, s.attempts, s.max_attempts,
            a.title, a.description, a.sms_message, a.business_name, a.website_url, a.contact_phone,
            a.slug, u.username,
            a.paused_at, a.archived_at,
            o.id AS order_id, o.amount_kobo, o.target_reach, o.ends_at, o.starts_at,
            o.daily_delivery_allowance, o.estimated_pages, o.free_ad_standing_id
       FROM advertisement_submissions s
       JOIN advertisements a ON a.id = s.advertisement_id
       JOIN users u ON u.id = s.owner_id
       JOIN advertisement_orders o ON o.advertisement_id = s.advertisement_id
      WHERE s.status IN ('pending', 'processing')
        AND s.attempts < s.max_attempts
        AND (s.available_at IS NULL OR s.available_at <= ?)
        AND a.paused_at IS NULL AND a.archived_at IS NULL
        AND o.status = 'successful'
        AND (o.starts_at IS NULL OR o.starts_at <= ?)
        AND (o.ends_at IS NULL OR o.ends_at > ?)
        AND (? IS NULL OR s.advertisement_id = ?)
      ORDER BY COALESCE(s.available_at, s.submitted_at) ASC, s.submitted_at ASC
      LIMIT ?`,
    [now, now, now, advertisementId ?? null, advertisementId ?? null, limit],
  );
}

async function campaignCost(advertisementId: string) {
  const row = await one<{ total: number }>(
    `SELECT COALESCE(SUM(cost_kobo), 0) AS total FROM sms_messages WHERE advertisement_id = ?`,
    [advertisementId],
  );
  return Number(row?.total) || 0;
}

async function uniqueReached(advertisementId: string) {
  const row = await one<{ total: number }>(
    `SELECT COUNT(DISTINCT phone) AS total FROM sms_messages
      WHERE advertisement_id = ? AND status IN ('submitted','accepted','delivered')`,
    [advertisementId],
  );
  return Number(row?.total) || 0;
}

async function globalCapacity(settings: Awaited<ReturnType<typeof getSmsSettings>>) {
  const [hourly, daily] = await Promise.all([
    one<{ total: number }>(
      `SELECT COUNT(*) AS total FROM sms_messages
        WHERE status IN ('submitting','submitted','accepted','delivered')
          AND COALESCE(submitted_at, last_attempt_at) >= ?`,
      [new Date(Date.now() - 3_600_000).toISOString()],
    ),
    one<{ total: number }>(
      `SELECT COUNT(*) AS total FROM sms_messages
        WHERE status IN ('submitting','submitted','accepted','delivered')
          AND COALESCE(submitted_at, last_attempt_at) >= ?`,
      [utcDayStart().toISOString()],
    ),
  ]);
  return Math.max(
    0,
    Math.min(
      settings.hourlySendLimit - (Number(hourly?.total) || 0),
      settings.dailySendLimit - (Number(daily?.total) || 0),
    ),
  );
}

/**
 * Adds eligible recipients to the durable queue for one campaign. The contact
 * gate is deliberately conservative: explicit consent, owner approval, no DND
 * match, no STOP suppression, the existing per-recipient frequency limits and
 * the campaign budget.
 */
async function enqueueRecipients(input: {
  campaign: CampaignWorkRow;
  limit: number;
  settings: Awaited<ReturnType<typeof getSmsSettings>>;
  estimatedCostPerMessageKobo: number;
}) {
  const { campaign, settings } = input;
  const limit = Math.max(0, Math.trunc(input.limit));
  if (!limit) return 0;

  const now = new Date();
  const spacingCutoff = new Date(now.getTime() - settings.minSpacingHours * 3_600_000).toISOString();
  const todayCutoff = utcDayStart(now).toISOString();
  const weekCutoff = new Date(now.getTime() - 7 * 86_400_000).toISOString();

  const allocated = await campaignCost(campaign.advertisement_id);
  const remainingBudget = Math.max(0, Number(campaign.amount_kobo) - allocated);
  // A complimentary placement has no paid budget to guard. Its package target
  // and duration are the only limits, exactly like a paid campaign.
  const budgetSlots = campaign.free_ad_standing_id
    ? limit
    : input.estimatedCostPerMessageKobo > 0
      ? Math.floor(remainingBudget / input.estimatedCostPerMessageKobo)
      : limit;
  const slots = Math.min(limit, budgetSlots);
  if (slots <= 0) return 0;

  // The purchased quantity is a hard ceiling for the whole campaign: messages
  // already queued plus this batch can never exceed the package.
  const target = Math.max(0, Number(campaign.target_reach) || 0);
  // A message the provider refused or that never got accepted does not count
  // against the purchased quantity: the advertiser paid for delivered reach, so
  // the campaign replaces that recipient with another number instead of ending
  // short. Pending and unknown rows still count, because replacing them could
  // send a second copy.
  const queuedTotal = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM sms_messages
      WHERE submission_id = ? AND status NOT IN ('failed', 'rejected')`,
    [campaign.submission_id],
  );
  const purchasedLeft = target > 0 ? Math.max(0, target - (Number(queuedTotal?.total) || 0)) : slots;
  const allowed = Math.min(slots, purchasedLeft);
  if (allowed <= 0) return 0;

  // The advertiser's own imported contacts come first, in import order, and the
  // shared network fills the remainder of the package. The selection is stored
  // on the campaign before anything is queued.
  await planCampaignRecipients({ campaign });
  let contacts = await selectPlannedRecipients({
    submissionId: campaign.submission_id,
    limit: allowed,
    settings,
  });
  // A personal contact can become ineligible after planning (an opt-out, DND or
  // spacing limit). Fill that gap from the rest of the audience when possible.
  if (contacts.length < allowed) {
    const topUp = await planCampaignRecipients({ campaign, extra: allowed - contacts.length });
    if (topUp.planned > 0) {
      contacts = await selectPlannedRecipients({
        submissionId: campaign.submission_id,
        limit: allowed,
        settings,
      });
    }
  }

  const nowIso = isoNow();
  let inserted = 0;
  for (const contact of contacts) {
    const result = await run(
      `INSERT OR IGNORE INTO sms_messages
        (id, submission_id, advertisement_id, owner_id, contact_id, phone,
         customer_reference, provider, status, pages, cost_kobo, currency,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'bulksmsnigeria', 'queued', ?, 0, 'NGN', ?, ?)`,
      [
        crypto.randomUUID(),
        isUniqueBySubmission(campaign.submission_id),
        campaign.advertisement_id,
        campaign.owner_id,
        contact.id,
        contact.phone,
        customerReference(campaign.submission_id, contact.phone),
        Math.max(1, Number(campaign.estimated_pages) || 1),
        nowIso,
        nowIso,
      ],
    );
    inserted += Number(result.rowsAffected) || 0;
  }

  // Stamping the groups that just received a message rotates the next batch,
  // and the next campaign, onto the groups that have been idle longest.
  const usedGroups = [
    ...new Set(contacts.map((contact) => contact.group_id).filter((id): id is string => Boolean(id))),
  ];
  if (usedGroups.length) {
    const stamp = isoNow();
    await run(
      `UPDATE sms_audience_groups SET last_used_at = ?, updated_at = ?
        WHERE id IN (${usedGroups.map(() => '?').join(',')})`,
      [stamp, stamp, ...usedGroups],
    );
  }
  return inserted;
}

async function claimMessage(id: string, maxAttempts: number) {
  const now = isoNow();
  const result = await run(
    `UPDATE sms_messages
        SET status = 'submitting', attempts = attempts + 1, last_attempt_at = ?, updated_at = ?
      WHERE id = ? AND status = 'queued' AND attempts < ?`,
    [now, now, id, maxAttempts],
  );
  if (Number(result.rowsAffected) !== 1) return false;
  return true;
}

/** Sends one already-claimed message and stores the provider outcome. */
async function sendQueuedMessage(input: {
  messageId: string;
  campaign: CampaignWorkRow;
  settings: Awaited<ReturnType<typeof getSmsSettings>>;
  callbackUrl: string;
}) {
  const message = await one<{
    id: string;
    phone: string;
    customer_reference: string;
  }>('SELECT id, phone, customer_reference FROM sms_messages WHERE id = ?', [input.messageId]);
  if (!message) return { sent: false, error: 'Message row disappeared.' };

  const prepared = prepareSmsText(smsBody(input.campaign, input.settings.senderId));
  try {
    const result = await getSmsProvider().send({
      to: message.phone,
      body: prepared.text,
      senderId: input.settings.senderId,
      reference: message.customer_reference,
      unicode: prepared.segments.unicode,
      callbackUrl: input.callbackUrl,
    });
    const now = isoNow();
    // The provider does not always echo a cost. Recording zero would make the
    // campaign look free and let it spend past its paid budget, so fall back to
    // the rate card for the pages it actually billed.
    const costKobo =
      result.costKobo > 0 ? result.costKobo : result.pages * input.settings.costPerPageKobo;
    await run(
      `UPDATE sms_messages
          SET status = 'submitted', provider_message_id = ?, provider_status = 'submitted',
              pages = ?, cost_kobo = ?, currency = ?, error = '',
              submitted_at = COALESCE(submitted_at, ?), next_attempt_at = NULL, updated_at = ?
        WHERE id = ?`,
      [result.messageId, result.pages, costKobo, result.currency, now, now, message.id],
    );
    return { sent: true };
  } catch (error) {
    const now = isoNow();
    const providerError = error instanceof SmsProviderError ? error : null;
    const code = providerError?.code || '';
    const attemptsRow = await one<{ attempts: number }>('SELECT attempts FROM sms_messages WHERE id = ?', [
      message.id,
    ]);
    const attempts = Number(attemptsRow?.attempts) || 1;

    // No HTTP response means acceptance cannot be proven. Retrying could send
    // the advertisement twice, so the recipient is parked as `unknown` for
    // reconciliation instead of being retried blindly.
    if (code === 'network_error') {
      await run(
        `UPDATE sms_messages
            SET status = 'unknown', provider_status = 'unknown', error = ?,
                next_attempt_at = NULL, updated_at = ?
          WHERE id = ?`,
        [
          'The provider did not confirm acceptance (timeout or connection error). The message was not retried to avoid a duplicate.',
          now,
          message.id,
        ],
      );
      return { sent: false, error: 'unknown' };
    }

    // Provider duplicate protection fired: the identical advertisement already
    // reached this number. Never retry it.
    if (code === 'BSNG-2012' || providerError?.httpStatus === 409) {
      await run(
        `UPDATE sms_messages SET status = 'duplicate', provider_status = 'duplicate',
                error = ?, next_attempt_at = NULL, updated_at = ? WHERE id = ?`,
        ['The provider reported an identical message to this number within the last minute, so it was not sent twice.', now, message.id],
      );
      return { sent: false, error: 'duplicate' };
    }

    // An empty provider wallet is temporary: stop the run and leave the
    // message queued for a later batch instead of burning its retry budget.
    if (/insufficient|balance|wallet|credit/i.test(`${code} ${providerError?.message || ''}`)) {
      await run(
        `UPDATE sms_messages
            SET status = 'queued', attempts = MAX(attempts - 1, 0), error = ?,
                next_attempt_at = ?, updated_at = ?
          WHERE id = ?`,
        [
          'The SMS account balance is too low to send right now; the message stays queued.',
          new Date(Date.now() + 60 * 60_000).toISOString(),
          now,
          message.id,
        ],
      );
      return { sent: false, error: 'insufficient_balance' };
    }

    const retry = Boolean(providerError?.retryable) && attempts < input.settings.maxAttempts;
    await run(
      `UPDATE sms_messages
          SET status = ?, error = ?, next_attempt_at = ?, updated_at = ?
        WHERE id = ?`,
      [
        retry ? 'queued' : 'failed',
        String(providerError?.message || (error instanceof Error ? error.message : 'SMS delivery failed.')).slice(0, 500),
        retry ? backoffIso(attempts) : null,
        now,
        message.id,
      ],
    );
    return { sent: false, error: retry ? 'retry' : 'failed' };
  }
}

export async function refreshCampaignSummary(submissionId: string) {
  const rows = await all<{ status: string; total: number; pages: number; cost: number }>(
    `SELECT status, COUNT(*) AS total, COALESCE(SUM(pages), 0) AS pages, COALESCE(SUM(cost_kobo), 0) AS cost
       FROM sms_messages WHERE submission_id = ? GROUP BY status`,
    [submissionId],
  );
  const byStatus = new Map(rows.map((row) => [row.status, Number(row.total) || 0]));
  const sent = ['submitted', 'accepted', 'delivered'].reduce(
    (sum, status) => sum + (byStatus.get(status) || 0),
    0,
  );
  const delivered = byStatus.get('delivered') || 0;
  const failed = (byStatus.get('failed') || 0) + (byStatus.get('rejected') || 0);
  const pending =
    (byStatus.get('queued') || 0) + (byStatus.get('submitting') || 0) + (byStatus.get('submitted') || 0) + (byStatus.get('accepted') || 0);
  const pages = rows.reduce((sum, row) => sum + (Number(row.pages) || 0), 0);
  const costKobo = rows.reduce((sum, row) => sum + (Number(row.cost) || 0), 0);
  const summary: DistributionSummary = {
    total: rows.reduce((sum, row) => sum + (Number(row.total) || 0), 0),
    sent,
    delivered,
    failed,
    pending,
    unknown: byStatus.get('unknown') || 0,
    skipped: byStatus.get('skipped') || 0,
    pages,
    costKobo,
    deliveryRate: sent > 0 ? Math.round((delivered / sent) * 1000) / 10 : 0,
  };
  const order = await one<{ target_reach: number }>(
    `SELECT o.target_reach FROM advertisement_orders o
      JOIN advertisement_submissions s ON s.advertisement_id = o.advertisement_id
     WHERE s.id = ?`,
    [submissionId],
  );
  const target = Number(order?.target_reach) || 0;
  summary.target = target;
  summary.uniqueReached = await uniqueReached(
    (
      await one<{ advertisement_id: string }>('SELECT advertisement_id FROM advertisement_submissions WHERE id = ?', [
        submissionId,
      ])
    )?.advertisement_id || '',
  );
  summary.shortfall = target > 0 ? Math.max(0, target - Number(summary.uniqueReached)) : 0;
  return summary;
}

async function finalizeCampaign(input: {
  campaign: CampaignWorkRow;
  outcome: 'published' | 'failed' | 'expired';
  reason: string;
  summary: DistributionSummary;
}) {
  const now = isoNow();
  const { campaign, summary } = input;
  await run(
    `UPDATE advertisement_submissions
        SET status = ?, lease_owner = NULL, lease_expires_at = NULL, completed_at = ?,
            distribution_summary = ?, last_error = ?, updated_at = ?
      WHERE id = ? AND status IN ('pending','processing')`,
    [
      input.outcome === 'failed' ? 'failed' : 'published',
      now,
      JSON.stringify(summary),
      input.reason.slice(0, 2000),
      now,
      campaign.submission_id,
    ],
  );
  const campaignStatus =
    input.outcome === 'expired' ? 'expired' : input.outcome === 'failed' ? 'failed' : 'completed';
  await run('UPDATE advertisement_orders SET campaign_status = ?, updated_at = ? WHERE id = ?', [
    campaignStatus,
    now,
    campaign.order_id,
  ]);
  if (input.outcome !== 'failed') {
    await run(
      `UPDATE advertisements SET status = 'active', published_at = COALESCE(published_at, ?), updated_at = ?
        WHERE id = ?`,
      [now, now, campaign.advertisement_id],
    );
  }
  await recordCampaignEvent({
    advertisementId: campaign.advertisement_id,
    eventType:
      input.outcome === 'expired'
        ? 'campaign_expired'
        : input.outcome === 'failed'
          ? 'campaign_failed'
          : 'campaign_completed',
    eventKey: `campaign_end:${campaign.order_id}:${campaignStatus}`,
    metadata: {
      uniqueReached: summary.uniqueReached || 0,
      target: summary.target || 0,
      shortfall: summary.shortfall || 0,
      delivered: summary.delivered || 0,
      failed: summary.failed || 0,
      reason: input.reason,
    },
    at: now,
  }).catch(() => undefined);
  await createNotification(campaign.owner_id, {
    title:
      input.outcome === 'failed'
        ? 'SMS campaign could not continue'
        : input.outcome === 'expired'
          ? 'SMS campaign period ended'
          : 'SMS campaign completed',
    body:
      input.outcome === 'failed'
        ? input.reason
        : `SMS campaign finished: ${summary.sent || 0} sent, ${summary.delivered || 0} delivered, ${summary.failed || 0} failed.`,
    kind: 'system',
  }).catch(() => undefined);
  return { status: input.outcome === 'failed' ? 'failed' : 'published' } as const;
}

/**
 * Main entry point used by the protected cron worker. Processes at most
 * `batchSize` messages per run so a large campaign never runs inside one
 * request. Every step is persisted, so a restart resumes safely.
 */
function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Batch size, number of batches and inter-batch delay, all tunable. */
function dispatchLimits(settings: Awaited<ReturnType<typeof getSmsSettings>>) {
  const batchSize = Math.min(200, Math.max(1, Math.trunc(settings.batchSize) || 25));
  const configuredBatches = Number(process.env.SMS_MAX_BATCHES_PER_RUN);
  const maxBatches =
    Number.isFinite(configuredBatches) && configuredBatches > 0
      ? Math.min(20, Math.trunc(configuredBatches))
      : 4;
  const configuredDelay = Number(process.env.SMS_BATCH_DELAY_MS);
  const delayMs =
    Number.isFinite(configuredDelay) && configuredDelay >= 0
      ? Math.min(10_000, Math.trunc(configuredDelay))
      : 300;
  const configuredMessageDelay = Number(process.env.SMS_MESSAGE_DELAY_MS);
  const messageDelayMs =
    Number.isFinite(configuredMessageDelay) && configuredMessageDelay >= 0
      ? Math.min(5_000, Math.trunc(configuredMessageDelay))
      : 250;
  return { batchSize, maxBatches, delayMs, messageDelayMs };
}

/**
 * Protected worker entry point. Each campaign is processed in small batches
 * (25 by default) with a short pause between them, and every step is persisted.
 * A terminated function, a deployment restart or a provider outage can never
 * lose progress: messages are claimed atomically in the database, the one-row
 * per recipient constraint prevents duplicates, and retries use backoff.
 */
export async function runSmsDispatch(
  options: {
    maxMessages?: number;
    callbackUrl?: string;
    /** Limit this execution to one campaign (used by the batch worker). */
    advertisementId?: string;
    maxBatches?: number;
    /** Persist and return when this much wall-clock time has been used. */
    timeBudgetMs?: number;
  } = {},
) {
  const settings = await getSmsSettings();
  const now = isoNow();
  await releaseExpiredLeases(now);
  await recoverStaleMessages(now);
  await recoverStaleAdvertiserPreviews();
  await expireEndedCampaigns(now);

  if (!settings.senderId) {
    return { ok: false as const, reason: 'sender_id_missing', processed: 0, sent: 0, failed: 0, batches: 0 };
  }
  if (!process.env.BULKSMS_API_KEY?.trim()) {
    return { ok: false as const, reason: 'provider_not_configured', processed: 0, sent: 0, failed: 0, batches: 0 };
  }

  // Checking the wallet first avoids claiming messages that cannot be paid for.
  // A provider outage leaves the campaign untouched for the next run.
  const balance = await getSmsProvider().balance().catch(() => null);
  if (balance && balance.total <= 0 && balance.smsWallet <= 0 && balance.universalWallet <= 0) {
    return { ok: false as const, reason: 'provider_balance_low', processed: 0, sent: 0, failed: 0, batches: 0 };
  }

  const limits = dispatchLimits(settings);
  const batchSize = limits.batchSize;
  const maxBatches = Math.max(1, Math.min(20, Math.trunc(options.maxBatches || limits.maxBatches)));
  const { delayMs, messageDelayMs } = limits;
  // Each execution is bounded. Anything not finished is already persisted in
  // Turso and is picked up by the next worker invocation.
  const startedAt = Date.now();
  const timeBudgetMs = Math.max(5_000, Math.trunc(options.timeBudgetMs || 55_000));
  const outOfTime = () => Date.now() - startedAt >= timeBudgetMs;
  const maxTotal = Math.max(1, Math.trunc(options.maxMessages || batchSize * maxBatches));
  const capacityStart = await globalCapacity(settings);
  let processed = 0;
  let sent = 0;
  let failed = 0;
  let batches = 0;
  let stopReason = '';
  const touched = new Set<string>();

  const campaigns = await activeCampaigns(now, 8, options.advertisementId);
  for (const campaign of campaigns) {
    if (processed >= maxTotal || processed >= capacityStart || stopReason || outOfTime()) break;
    touched.add(campaign.submission_id);

    // The purchased quantity is the only campaign limit. Nothing is subtracted
    // for messages already sent today: campaigns are no longer paced by a
    // daily allowance, so `quota` is simply what is left of the package.
    const quota = calculateDailyQuota({
      target: Number(campaign.target_reach) || 0,
      reached: await uniqueReached(campaign.advertisement_id),
      endsAt: campaign.ends_at,
      allowance: Number(campaign.daily_delivery_allowance) || undefined,
    });
    let dailySlots = quota;

    if (dailySlots <= 0) {
      const summary = await refreshCampaignSummary(campaign.submission_id);
      await finalizeCampaign({
        campaign,
        outcome: 'published',
        reason: 'Package reach target met.',
        summary,
      });
      continue;
    }

    const body = smsBody(campaign, settings.senderId);
    const prepared = prepareSmsText(body);
    // Budget against the largest page count this campaign has actually been
    // billed for. Local segmentation can undercount what the provider charges
    // (the legacy campaigns were quoted one page and billed two), and that gap
    // is what silently exhausted a paid budget part-way through delivery.
    const observed = await one<{ pages: number }>(
      `SELECT COALESCE(MAX(pages), 0) AS pages FROM sms_messages
        WHERE submission_id = ? AND cost_kobo > 0`,
      [campaign.submission_id],
    );
    const billablePages = Math.max(prepared.segments.pages, Number(observed?.pages) || 0);
    const estimatedCost = billablePages * settings.costPerPageKobo;

    // The advertiser gets the first copy of the campaign — free, and outside the
    // purchased quantity — and the audience is only enqueued once the provider
    // accepts it. A failed preview holds the campaign for a later retry.
    const preview = await ensureAdvertiserPreview({
      submissionId: campaign.submission_id,
      advertisementId: campaign.advertisement_id,
      userId: campaign.owner_id,
    });
    const previewReady = await advanceAdvertiserPreview({
      preview,
      body: prepared.text,
      senderId: settings.senderId,
      callbackUrl: options.callbackUrl || '',
    });
    if (!previewReady) {
      await run(
        `UPDATE advertisement_submissions SET status = 'pending', available_at = ?, updated_at = ?
          WHERE id = ? AND status IN ('pending','processing')`,
        [new Date(Date.now() + 5 * 60_000).toISOString(), isoNow(), campaign.submission_id],
      );
      continue;
    }

    for (let batch = 0; batch < maxBatches; batch++) {
      if (processed >= maxTotal || processed >= capacityStart || stopReason || dailySlots <= 0 || outOfTime()) break;
      const capacity = await globalCapacity(settings);
      if (capacity <= 0) {
        stopReason = 'global_rate_limit';
        break;
      }

      const queued = await one<{ total: number }>(
        `SELECT COUNT(*) AS total FROM sms_messages
          WHERE submission_id = ? AND status = 'queued' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)`,
        [campaign.submission_id, isoNow()],
      );
      if ((Number(queued?.total) || 0) === 0) {
        await enqueueRecipients({
          campaign,
          limit: Math.min(dailySlots, batchSize, capacity, maxTotal - processed),
          settings,
          estimatedCostPerMessageKobo: estimatedCost,
        });
      }

      const available = await all<{ id: string }>(
        `SELECT id FROM sms_messages
          WHERE submission_id = ? AND status = 'queued'
            AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
          ORDER BY created_at ASC LIMIT ?`,
        [campaign.submission_id, isoNow(), Math.min(batchSize, maxTotal - processed, capacity)],
      );
      if (!available.length) break;

      await run(
        `UPDATE advertisement_submissions SET status = 'processing', processing_started_at = COALESCE(processing_started_at, ?),
                updated_at = ? WHERE id = ?`,
        [now, isoNow(), campaign.submission_id],
      );

      let sentThisBatch = 0;
      for (const row of available) {
        if (processed >= maxTotal || processed >= capacityStart || outOfTime()) break;
        const claimed = await claimMessage(row.id, settings.maxAttempts);
        if (!claimed) continue;
        processed += 1;
        const outcome = await sendQueuedMessage({
          messageId: row.id,
          campaign,
          settings,
          callbackUrl: options.callbackUrl || '',
        });
        if (outcome.sent) {
          sent += 1;
          sentThisBatch += 1;
        } else if (outcome.error === 'insufficient_balance') {
          stopReason = 'provider_balance_low';
          break;
        } else if (outcome.error !== 'retry' && outcome.error !== 'duplicate') {
          failed += 1;
        }
        // A built-in pause paces the burst without needing a scheduler: the
        // provider is called one message at a time, with a short gap between.
        if (messageDelayMs > 0) await sleep(messageDelayMs);
      }

      if (sentThisBatch > 0) {
        dailySlots -= sentThisBatch;
        batches += 1;
      }
      if (stopReason || sentThisBatch === 0) break;
      if (batch < maxBatches - 1) await sleep(delayMs);
    }

    const summary = await refreshCampaignSummary(campaign.submission_id);
    await run('UPDATE advertisement_submissions SET distribution_summary = ?, updated_at = ? WHERE id = ?', [
      JSON.stringify(summary),
      isoNow(),
      campaign.submission_id,
    ]);
    if (processed < maxTotal && processed < capacityStart) {
      await recordCampaignEvent({
        advertisementId: campaign.advertisement_id,
        eventType: 'batch_sent',
        eventKey: `sms_batch:${campaign.submission_id}:${utcDayKey(new Date())}:${summary.sent}:${batches}`,
        metadata: {
          sent: summary.sent,
          delivered: summary.delivered,
          failed: summary.failed,
          pending: summary.pending,
          pages: summary.pages,
        },
        at: isoNow(),
      }).catch(() => undefined);
    }

    if (processed >= maxTotal || processed >= capacityStart || stopReason || outOfTime()) {
      // The run is out of budget or provider capacity. Keep the queue durable
      // and let the next invocation continue from exactly this point.
      await run(
        `UPDATE advertisement_submissions SET status = 'processing', available_at = ?, updated_at = ?
          WHERE id = ? AND status IN ('pending','processing')`,
        [new Date(Date.now() + 60_000).toISOString(), isoNow(), campaign.submission_id],
      );
      continue;
    }

    const totalCost = await campaignCost(campaign.advertisement_id);
    const reached = Number(summary.uniqueReached) || 0;
    const target = Number(campaign.target_reach) || 0;
    const targetMet = target > 0 && reached >= target;
    const expired = Boolean(campaign.ends_at && Date.parse(campaign.ends_at) <= Date.now());
    // One more message than the paid amount can buy means the budget, not the
    // audience, is what stopped the campaign. The old check only fired after
    // the money was already spent to the last kobo, so a campaign could be
    // reported as "no eligible recipients" when it had simply run out of funds.
    const budgetExhausted =
      !campaign.free_ad_standing_id && totalCost + estimatedCost > Number(campaign.amount_kobo);
    const remaining = await one<{ total: number }>(
      `SELECT COUNT(*) AS total FROM sms_messages WHERE submission_id = ? AND status = 'queued'`,
      [campaign.submission_id],
    );
    const queuedRemaining = Number(remaining?.total) || 0;
    // Recipients the plan still owes a message. They are usually waiting for
    // their frequency window (48-hour spacing, daily or weekly cap) rather than
    // being permanently unreachable, so they must not end the campaign.
    const planned = await one<{ total: number }>(
      `SELECT COUNT(*) AS total FROM campaign_recipients cr
        WHERE cr.submission_id = ?
          AND NOT EXISTS (SELECT 1 FROM sms_messages m
                           WHERE m.submission_id = cr.submission_id AND m.phone = cr.phone)`,
      [campaign.submission_id],
    );
    const plannedRemaining = Number(planned?.total) || 0;
    const targetRemaining = Math.max(0, target - reached);

    if (targetMet) {
      await finalizeCampaign({ campaign, outcome: 'published', reason: 'Package reach target met.', summary });
    } else if (budgetExhausted) {
      await finalizeCampaign({
        campaign,
        outcome: 'failed',
        reason: `The campaign reached its paid SMS budget (${summary.pages || 0} pages) before the reach target. No further messages were sent.`,
        summary,
      });
    } else if (expired) {
      await finalizeCampaign({ campaign, outcome: 'expired', reason: 'The purchased campaign period ended.', summary });
    } else if (queuedRemaining > 0) {
      // The campaign is still running; only its next batch is in the future.
      // Messages already submitted are waiting for provider delivery reports,
      // not for the worker, so they must not keep the campaign open forever.
      await run(
        `UPDATE advertisement_submissions SET status = 'processing', available_at = ?, updated_at = ? WHERE id = ?`,
        [new Date(Date.now() + 60_000).toISOString(), isoNow(), campaign.submission_id],
      );
    } else if (dailySlots <= 0) {
      await finalizeCampaign({
        campaign,
        outcome: 'published',
        reason: 'Package reach target met.',
        summary,
      });
    } else if (plannedRemaining > 0 || targetRemaining > 0) {
      // The package is not delivered yet. Recipients already planned may be
      // waiting for their frequency window, and fresh numbers can still be
      // planned from the network, so the campaign stays open and is retried
      // instead of being declared finished with recipients still owed a
      // message. It still ends at the purchased expiry.
      await run(
        `UPDATE advertisement_submissions SET status = 'processing', available_at = ?, updated_at = ?
          WHERE id = ? AND status IN ('pending','processing')`,
        [new Date(Date.now() + RECIPIENT_HOLD_MS).toISOString(), isoNow(), campaign.submission_id],
      );
    } else {
      await finalizeCampaign({
        campaign,
        outcome: 'published',
        reason: `Distribution finished with ${reached} unique recipient${reached === 1 ? '' : 's'}.`,
        summary,
      });
    }
  }

  return {
    ok: true as const,
    processed,
    sent,
    failed,
    campaigns: touched.size,
    batches,
    ...(stopReason ? { reason: stopReason } : {}),
  };
}
/** Applies a provider delivery webhook idempotently. */
export async function applyDeliveryUpdate(input: {
  providerMessageId: string;
  recipient: string;
  providerStatus: string;
  status: 'delivered' | 'failed';
  customerReference?: string;
  payload?: string;
}) {
  const now = isoNow();
  const inserted = await run(
    `INSERT OR IGNORE INTO sms_delivery_events
      (id, provider, provider_message_id, recipient, provider_status, status, payload, received_at)
     VALUES (?, 'bulksmsnigeria', ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      input.providerMessageId,
      input.recipient,
      input.providerStatus.slice(0, 60),
      input.status,
      (input.payload || '{}').slice(0, 8000),
      now,
    ],
  );
  if (Number(inserted.rowsAffected) === 0) return { updated: false, duplicate: true };

  // Provider events can arrive late or out of order. A delivered message is
  // final: a stale failure event must never downgrade it, or the customer sees
  // a failure for a message that actually reached the phone.
  const result = await run(
    `UPDATE sms_messages
        SET status = ?, provider_status = ?, delivered_at = CASE WHEN ? = 'delivered' THEN ? ELSE delivered_at END,
            error = CASE WHEN ? = 'failed' THEN ? ELSE error END, updated_at = ?
      WHERE provider_message_id = ? AND phone = ?
        AND (status <> 'delivered' OR ? = 'delivered')`,
    [
      input.status,
      input.providerStatus.slice(0, 60),
      input.status,
      now,
      input.status,
      input.status === 'failed' ? `Provider reported ${input.providerStatus}.` : '',
      now,
      input.providerMessageId,
      input.recipient,
      input.status,
    ],
  );
  // A number whose carrier reports a hard failure twice is dead to us: dead,
  // invalid or permanently blocked. Suppress it so no future campaign spends
  // another paid slot buying the same failure. One report is not enough,
  // because a single undeliv can be a transient network problem.
  if (input.status === 'failed' && /undeliv|reject|invalid|expir/i.test(input.providerStatus)) {
    const hard = await one<{ total: number }>(
      `SELECT COUNT(*) AS total FROM sms_messages
        WHERE phone = ? AND status IN ('failed', 'rejected')
          AND provider_status IN ('undeliv', 'rejectd', 'invalid', 'expired')`,
      [input.recipient],
    );
    const failures = Number(hard?.total) || 0;
    if (failures >= 2) {
      await run(
        `INSERT OR IGNORE INTO sms_suppressions
           (phone, reason, source, note, created_at, updated_at)
         VALUES (?, 'undeliverable', 'provider_report', ?, ?, ?)`,
        [
          input.recipient,
          `Removed after ${failures} failed deliveries ending with ${input.providerStatus}.`,
          now,
          now,
        ],
      ).catch(() => undefined);
    }
  }

  return { updated: Number(result.rowsAffected) > 0, duplicate: false };
}

/**
 * Polling fallback for missed webhooks. Only recent submitted messages are
 * checked, and the provider message id is reused so the update is idempotent.
 */
export async function syncProviderDeliveryReports(limit = 10) {
  const rows = await all<{ provider_message_id: string; phone: string }>(
    `SELECT provider_message_id, phone FROM sms_messages
      WHERE status IN ('submitted','accepted') AND provider_message_id IS NOT NULL
        AND submitted_at <= ?
      GROUP BY provider_message_id, phone
      ORDER BY submitted_at ASC LIMIT ?`,
    [new Date(Date.now() - 5 * 60_000).toISOString(), Math.min(50, Math.max(1, limit))],
  );
  if (!rows.length) return { checked: 0, updated: 0 };
  const provider = getSmsProvider();
  let updated = 0;
  const ids = [...new Set(rows.map((row) => row.provider_message_id))];
  for (const messageId of ids) {
    try {
      const report = await provider.deliveryReports(messageId);
      for (const item of report.reports) {
        if (item.status === 'pending') continue;
        const result = await applyDeliveryUpdate({
          providerMessageId: messageId,
          recipient: item.recipient,
          providerStatus: item.deliveryStatus,
          status: item.status,
        });
        if (result.updated) updated += 1;
      }
    } catch {
      // A provider outage must not fail the whole worker run.
    }
  }
  return { checked: ids.length, updated };
}

export async function requeueSubmission(id: string) {
  const row = await one<SubmissionRow>('SELECT * FROM advertisement_submissions WHERE id = ?', [id]);
  if (!row) throw new ApiError(404, 'Campaign not found.');
  if (!['failed', 'cancelled'].includes(row.status)) {
    throw new ApiError(409, 'Only failed or cancelled campaigns can be requeued.');
  }
  const now = isoNow();
  await run(
    `UPDATE advertisement_submissions
        SET status = 'pending', attempts = 0, available_at = ?, lease_owner = NULL,
            lease_expires_at = NULL, completed_at = NULL, last_error = '', updated_at = ?
      WHERE id = ?`,
    [now, now, id],
  );
  // Failed messages from the prior run stay failed; the unique constraint
  // prevents a recipient who was already reached from being queued again.
  await run(
    `UPDATE sms_messages SET status = 'queued', next_attempt_at = ?, error = '', updated_at = ?
      WHERE submission_id = ? AND status = 'failed' AND attempts < 3`,
    [now, now, id],
  );
  return { ok: true };
}

/** Queue counters for the signed internal operations API. */
export async function smsQueueStats() {
  const counts = await one<Record<string, number>>(
    `SELECT
       COUNT(*) AS total,
       COALESCE(SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END), 0) AS queued,
       COALESCE(SUM(CASE WHEN status = 'submitting' THEN 1 ELSE 0 END), 0) AS submitting,
       COALESCE(SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END), 0) AS submitted,
       COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered,
       COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
       COALESCE(SUM(CASE WHEN status = 'duplicate' THEN 1 ELSE 0 END), 0) AS duplicates
     FROM sms_messages`,
  );
  return {
    total: Number(counts?.total) || 0,
    queued: Number(counts?.queued) || 0,
    submitting: Number(counts?.submitting) || 0,
    submitted: Number(counts?.submitted) || 0,
    delivered: Number(counts?.delivered) || 0,
    failed: Number(counts?.failed) || 0,
    duplicates: Number(counts?.duplicates) || 0,
  };
}
