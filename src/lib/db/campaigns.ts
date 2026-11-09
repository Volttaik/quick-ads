import 'server-only';

import { all, isoNow, newId, one, run } from '@/lib/db/client';

/**
 * Every campaign timestamp is stored as ISO-8601 UTC and grouped by UTC day.
 * The dashboard labels daily activity as UTC so a send near midnight cannot
 * appear on two different days in two different views.
 */
export const CAMPAIGN_TIMEZONE = 'UTC';

export type CampaignChannel = 'system' | 'recipient' | 'group' | 'status';

export function utcDayStart(date: Date = new Date()) {
  const value = new Date(date);
  value.setUTCHours(0, 0, 0, 0);
  return value;
}

export function utcDayKey(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

export function nextUtcMidnight(from: Date = new Date()) {
  const value = new Date(from);
  value.setUTCHours(24, 0, 0, 0);
  return value;
}

export function campaignEnd(startIso: string, durationDays: number) {
  const start = Date.parse(startIso);
  const days = Math.max(1, Math.trunc(Number(durationDays) || 1));
  return new Date((Number.isFinite(start) ? start : Date.now()) + days * 86_400_000).toISOString();
}

/**
 * Retained for reports and older call sites. Delivery is no longer paced by a
 * daily allowance: a paid campaign starts immediately and runs in 100-recipient
 * batches, one batch per campaign every 60 seconds (see
 * `src/lib/sms/batch-worker.ts`). The purchased quantity itself is the limit.
 */
export const MIN_DAILY_DELIVERIES = 10;

/**
 * The number of individual sends the campaign may still make. This used to be
 * a daily slice calculated from the purchased window, which made a 1,000
 * recipient campaign wait days before finishing. It is now simply everything
 * that is left of the purchased target; batching and provider rate limits, not
 * a calendar, control the pace.
 */
export function calculateDailyQuota(input: {
  target: number;
  reached: number;
  endsAt?: string | null;
  /** Snapshot from the order; kept for compatibility with stored reports. */
  allowance?: number;
  now?: Date;
}) {
  const target = Math.max(0, Math.trunc(Number(input.target) || 0));
  const reached = Math.max(0, Math.trunc(Number(input.reached) || 0));
  return Math.max(0, target - reached);
}

export async function sentTodayForAdvertisement(advertisementId: string, now: Date = new Date()) {
  const row = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM advertisement_distributions
      WHERE advertisement_id = ? AND destination_type = 'recipient'
        AND status IN ('sent', 'delivered', 'read') AND sent_at >= ?`,
    [advertisementId, utcDayStart(now).toISOString()],
  );
  return Number(row?.total) || 0;
}

export async function recordCampaignEvent(input: {
  advertisementId: string;
  eventType: string;
  eventKey?: string;
  channel?: CampaignChannel;
  batchId?: string | null;
  messageId?: string | null;
  metadata?: Record<string, unknown>;
  at?: string;
}) {
  const at = input.at || isoNow();
  const eventKey = input.eventKey || `${input.eventType}:${newId()}`;
  await run(
    `INSERT OR IGNORE INTO campaign_events
      (id, advertisement_id, event_type, channel, batch_id, message_id, metadata, event_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      input.advertisementId,
      String(input.eventType).slice(0, 60),
      input.channel || 'system',
      input.batchId || null,
      input.messageId || null,
      JSON.stringify(input.metadata || {}).slice(0, 4000),
      eventKey,
      at,
    ],
  );
}

export type CampaignEventRow = {
  event_type: string;
  channel: string;
  metadata: string;
  created_at: string;
};

export async function listCampaignEvents(advertisementId: string, limit = 60) {
  return all<CampaignEventRow>(
    `SELECT event_type, channel, metadata, created_at
       FROM campaign_events WHERE advertisement_id = ?
      ORDER BY created_at DESC LIMIT ?`,
    [advertisementId, Math.min(Math.max(Math.trunc(limit) || 60, 1), 200)],
  );
}

/**
 * Ends campaigns whose purchased period has elapsed. Pending work becomes a
 * completed campaign with its real (possibly short) reach — it is never
 * silently deleted and no recipients are invented.
 */
export async function expireEndedCampaigns(now: string = isoNow()) {
  const rows = await all<{ id: string; advertisement_id: string }>(
    `SELECT id, advertisement_id FROM advertisement_orders
      WHERE status = 'successful' AND campaign_status = 'active'
        AND ends_at IS NOT NULL AND ends_at <= ?`,
    [now],
  );
  for (const row of rows) {
    await run(
      `UPDATE advertisement_orders SET campaign_status = 'expired', updated_at = ?
        WHERE id = ? AND campaign_status = 'active'`,
      [now, row.id],
    );
    await run(
      `UPDATE advertisement_submissions
          SET status = 'published', lease_owner = NULL, lease_expires_at = NULL,
              completed_at = COALESCE(completed_at, ?), updated_at = ?
        WHERE advertisement_id = ? AND status = 'pending'`,
      [now, now, row.advertisement_id],
    );
    await recordCampaignEvent({
      advertisementId: row.advertisement_id,
      eventType: 'campaign_expired',
      eventKey: `campaign_expired:${row.id}`,
      metadata: { reason: 'The purchased campaign period ended.' },
      at: now,
    });
  }
  return rows.length;
}
