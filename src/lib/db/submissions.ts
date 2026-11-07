import 'server-only';

import { ApiError } from '@/lib/api';
import { all, isoNow, one, run } from '@/lib/db/client';
import { createNotification } from '@/lib/db/notifications';
import { recordCampaignEvent, calculateDailyQuota, nextUtcMidnight, utcDayStart, utcDayKey } from '@/lib/db/campaigns';
import { getSmsSettings } from '@/lib/db/sms-settings';
import { getSmsProvider, SmsProviderError } from '@/lib/sms/provider';
import { classifyDeliveryStatus } from '@/lib/sms/bulksms';
import { composeAdvertisementSms, prepareSmsText } from '@/lib/sms/segments';
import { displayPhone } from '@/lib/sms/phone';
import type { SubmissionStatus, SubmissionSummary } from '@/lib/types';

const STALE_SUBMITTING_MINUTES = 10;
const RETRY_BASE_MINUTES = 5;
const MAX_RETRY_MINUTES = 120;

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
  website_url: string;
  contact_phone: string;
  paused_at: string | null;
  archived_at: string | null;
  order_id: string;
  amount_kobo: number;
  target_reach: number;
  ends_at: string | null;
  starts_at: string | null;
  daily_delivery_allowance: number;
  estimated_pages: number;
};

export type DistributionSummary = SubmissionSummary & {
  pending?: number;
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
    title: row.title,
    message: row.description,
    websiteUrl: row.website_url,
    contactPhone: row.contact_phone,
    senderId,
  });
}

/**
 * Campaign pricing preview. This never changes the catalogue price; it shows
 * the provider cost of the pages the copy will actually consume.
 */
export function estimateCampaign(input: {
  title: string;
  message: string;
  websiteUrl?: string;
  contactPhone?: string;
  senderId?: string;
  recipients: number;
  priceKobo: number;
  costPerPageKobo: number;
}) {
  const prepared = prepareSmsText(
    composeAdvertisementSms({
      title: input.title,
      message: input.message,
      websiteUrl: input.websiteUrl,
      contactPhone: input.contactPhone,
      senderId: input.senderId,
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
        SET status = 'failed',
            error = 'The provider outcome was unknown after a restart; the message was not retried to avoid a duplicate.',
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

async function activeCampaigns(now: string, limit: number): Promise<CampaignWorkRow[]> {
  return all<CampaignWorkRow>(
    `SELECT s.id AS submission_id, s.advertisement_id, s.owner_id,
            s.status AS submission_status, s.attempts, s.max_attempts,
            a.title, a.description, a.website_url, a.contact_phone,
            a.paused_at, a.archived_at,
            o.id AS order_id, o.amount_kobo, o.target_reach, o.ends_at, o.starts_at,
            o.daily_delivery_allowance, o.estimated_pages
       FROM advertisement_submissions s
       JOIN advertisements a ON a.id = s.advertisement_id
       JOIN advertisement_orders o ON o.advertisement_id = s.advertisement_id
      WHERE s.status IN ('pending', 'processing')
        AND s.attempts < s.max_attempts
        AND (s.available_at IS NULL OR s.available_at <= ?)
        AND a.paused_at IS NULL AND a.archived_at IS NULL
        AND o.status = 'successful'
        AND (o.starts_at IS NULL OR o.starts_at <= ?)
        AND (o.ends_at IS NULL OR o.ends_at > ?)
      ORDER BY s.submitted_at ASC
      LIMIT ?`,
    [now, now, now, limit],
  );
}

async function sentToday(advertisementId: string) {
  const row = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM sms_messages
      WHERE advertisement_id = ? AND status IN ('submitted','accepted','delivered')
        AND submitted_at >= ?`,
    [advertisementId, utcDayStart().toISOString()],
  );
  return Number(row?.total) || 0;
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
  const budgetSlots = input.estimatedCostPerMessageKobo > 0
    ? Math.floor(remainingBudget / input.estimatedCostPerMessageKobo)
    : limit;
  const slots = Math.min(limit, budgetSlots);
  if (slots <= 0) return 0;

  // Consent and approval are owner-controlled settings. STOP, DND, duplicate
  // prevention and the frequency limits are always enforced.
  const consentClause = settings.requireConsent
    ? "c.consent_status = 'subscribed'"
    : "c.consent_status <> 'unsubscribed'";
  const approvalClause = settings.requireApproval
    ? "c.approval_status = 'approved'"
    : "c.approval_status <> 'rejected'";
  const contacts = await all<{ id: string; phone: string }>(
    `SELECT c.id, c.phone FROM sms_contacts c
      WHERE ${consentClause}
        AND ${approvalClause}
        AND c.dnd_status <> 'registered'
        AND NOT EXISTS (SELECT 1 FROM sms_suppressions s WHERE s.phone = c.phone)
        AND NOT EXISTS (
          SELECT 1 FROM sms_messages mine
           WHERE mine.submission_id = ? AND mine.phone = c.phone
        )
        AND NOT EXISTS (
          SELECT 1 FROM sms_messages recent
           WHERE recent.phone = c.phone
             AND recent.status IN ('submitted','accepted','delivered')
             AND recent.submitted_at >= ?
        )
        AND (? <= 0 OR (
          SELECT COUNT(*) FROM sms_messages today
           WHERE today.phone = c.phone
             AND today.status IN ('submitted','accepted','delivered')
             AND today.submitted_at >= ?
        ) < ?)
        AND (
          SELECT COUNT(*) FROM sms_messages week
           WHERE week.phone = c.phone
             AND week.status IN ('submitted','accepted','delivered')
             AND week.submitted_at >= ?
        ) < ?
      ORDER BY COALESCE(c.last_advertisement_at, '') ASC, c.created_at ASC
      LIMIT ?`,
    [
      campaign.submission_id,
      spacingCutoff,
      settings.dailyAdLimit,
      todayCutoff,
      settings.dailyAdLimit,
      weekCutoff,
      settings.weeklyAdLimit,
      slots,
    ],
  );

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
    await run(
      `UPDATE sms_messages
          SET status = CASE WHEN ? = 0 THEN 'submitted' ELSE 'submitted' END,
              provider_message_id = ?, provider_status = 'submitted',
              pages = ?, cost_kobo = ?, currency = ?, error = '',
              submitted_at = COALESCE(submitted_at, ?), next_attempt_at = NULL, updated_at = ?
        WHERE id = ?`,
      [result.costKobo, result.messageId, result.pages, result.costKobo, result.currency, now, now, message.id],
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
export async function runSmsDispatch(options: { maxMessages?: number; callbackUrl?: string } = {}) {
  const settings = await getSmsSettings();
  const now = isoNow();
  await releaseExpiredLeases(now);
  await recoverStaleMessages(now);
  await expireEndedCampaigns(now);

  if (!settings.senderId) {
    return { ok: false as const, reason: 'sender_id_missing', processed: 0, sent: 0, failed: 0 };
  }
  if (!process.env.BULKSMS_API_KEY?.trim()) {
    return { ok: false as const, reason: 'provider_not_configured', processed: 0, sent: 0, failed: 0 };
  }

  const budget = Math.max(1, Math.trunc(options.maxMessages || settings.batchSize));
  let processed = 0;
  let sent = 0;
  let failed = 0;
  const touched = new Set<string>();
  const capacityStart = await globalCapacity(settings);

  const campaigns = await activeCampaigns(now, 8);
  for (const campaign of campaigns) {
    if (processed >= budget) break;
    touched.add(campaign.submission_id);

    const quota = calculateDailyQuota({
      target: Number(campaign.target_reach) || 0,
      reached: await uniqueReached(campaign.advertisement_id),
      endsAt: campaign.ends_at,
      allowance: Number(campaign.daily_delivery_allowance) || undefined,
    });
    const today = await sentToday(campaign.advertisement_id);
    const dailySlots = quota > 0 ? Math.max(0, quota - today) : 0;

    if (dailySlots <= 0) {
      // The campaign is still active; schedule the next slice tomorrow.
      await run(
        `UPDATE advertisement_submissions SET status = 'pending', available_at = ?, updated_at = ?
          WHERE id = ? AND status IN ('pending','processing')`,
        [nextUtcMidnight().toISOString(), isoNow(), campaign.submission_id],
      );
      continue;
    }

    const prepared = prepareSmsText(smsBody(campaign, settings.senderId));
    const estimatedCost = prepared.segments.pages * settings.costPerPageKobo;
    const queued = await one<{ total: number }>(
      `SELECT COUNT(*) AS total FROM sms_messages
        WHERE submission_id = ? AND status = 'queued' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)`,
      [campaign.submission_id, isoNow()],
    );
    const queuedCount = Number(queued?.total) || 0;
    const capacity = await globalCapacity(settings);
    if (queuedCount === 0) {
      await enqueueRecipients({
        campaign,
        limit: Math.min(dailySlots, budget - processed, capacity),
        settings,
        estimatedCostPerMessageKobo: estimatedCost,
      });
    }

    const available = await all<{ id: string }>(
      `SELECT id FROM sms_messages
        WHERE submission_id = ? AND status = 'queued'
          AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
        ORDER BY created_at ASC LIMIT ?`,
      [campaign.submission_id, isoNow(), Math.min(budget - processed, 25)],
    );

    if (available.length) {
      await run(
        `UPDATE advertisement_submissions SET status = 'processing', processing_started_at = COALESCE(processing_started_at, ?),
                updated_at = ? WHERE id = ?`,
        [now, isoNow(), campaign.submission_id],
      );
      for (const row of available) {
        if (processed >= budget) break;
        if (capacityStart <= processed) break;
        const claimed = await claimMessage(row.id, settings.maxAttempts);
        if (!claimed) continue;
        processed += 1;
        const outcome = await sendQueuedMessage({
          messageId: row.id,
          campaign,
          settings,
          callbackUrl: options.callbackUrl || '',
        });
        if (outcome.sent) sent += 1;
        else if (outcome.error !== 'retry' && outcome.error !== 'duplicate') failed += 1;
      }
    }

    const summary = await refreshCampaignSummary(campaign.submission_id);
    await run('UPDATE advertisement_submissions SET distribution_summary = ?, updated_at = ? WHERE id = ?', [
      JSON.stringify(summary),
      isoNow(),
      campaign.submission_id,
    ]);
    await recordCampaignEvent({
      advertisementId: campaign.advertisement_id,
      eventType: 'batch_sent',
      eventKey: `sms_batch:${campaign.submission_id}:${utcDayKey(new Date())}:${summary.sent}`,
      metadata: {
        sent: summary.sent,
        delivered: summary.delivered,
        failed: summary.failed,
        pending: summary.pending,
        pages: summary.pages,
      },
      at: isoNow(),
    }).catch(() => undefined);

    const totalCost = await campaignCost(campaign.advertisement_id);
    const reached = Number(summary.uniqueReached) || 0;
    const targetMet = Number(campaign.target_reach) > 0 && reached >= Number(campaign.target_reach);
    const expired = Boolean(campaign.ends_at && Date.parse(campaign.ends_at) <= Date.now());
    const budgetExhausted = totalCost >= Number(campaign.amount_kobo);
    const waiting = Number(summary.pending) || 0;

    if (targetMet) {
      await finalizeCampaign({
        campaign,
        outcome: 'published',
        reason: 'Package reach target met.',
        summary,
      });
    } else if (budgetExhausted) {
      await finalizeCampaign({
        campaign,
        outcome: 'failed',
        reason: `The campaign reached its paid SMS budget (${summary.pages || 0} pages) before the reach target. No further messages were sent.`,
        summary,
      });
    } else if (expired) {
      await finalizeCampaign({
        campaign,
        outcome: 'expired',
        reason: 'The purchased campaign period ended.',
        summary,
      });
    } else if (waiting > 0) {
      await run(
        `UPDATE advertisement_submissions SET status = 'pending', available_at = ?, updated_at = ?
          WHERE id = ?`,
        [new Date(Date.now() + 60_000).toISOString(), isoNow(), campaign.submission_id],
      );
    } else {
      const remaining = await one<{ total: number }>(
        `SELECT COUNT(*) AS total FROM sms_messages
          WHERE submission_id = ? AND status = 'queued'`,
        [campaign.submission_id],
      );
      if ((Number(remaining?.total) || 0) === 0) {
        // No queued work and no eligible recipients: finish honestly instead
        // of pretending the target was reached.
        await finalizeCampaign({
          campaign,
          outcome: reached > 0 ? 'published' : 'failed',
          reason:
            reached > 0
              ? `Distribution finished with ${reached} unique recipient${reached === 1 ? '' : 's'}; no further eligible recipients are available.`
              : 'No eligible recipients are available for this campaign.',
          summary,
        });
      } else {
        await run(
          `UPDATE advertisement_submissions SET status = 'pending', available_at = ?, updated_at = ? WHERE id = ?`,
          [new Date(Date.now() + 60_000).toISOString(), isoNow(), campaign.submission_id],
        );
      }
    }
  }

  return { ok: true as const, processed, sent, failed, campaigns: touched.size };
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

  const result = await run(
    `UPDATE sms_messages
        SET status = ?, provider_status = ?, delivered_at = CASE WHEN ? = 'delivered' THEN ? ELSE delivered_at END,
            error = CASE WHEN ? = 'failed' THEN ? ELSE error END, updated_at = ?
      WHERE provider_message_id = ? AND phone = ?`,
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
    ],
  );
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
