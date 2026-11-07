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
 * Every advertisement is entitled to at least this many deliveries per UTC
 * day. Entry-level advertising previously received only a handful of messages
 * a day; the allowance raises that floor to ten while larger campaigns keep
 * their faster pacing. The daily window resets at UTC midnight through the
 * same sent_today counting every other campaign limit uses.
 */
export const MIN_DAILY_DELIVERIES = 10;

/**
 * The number of individual sends allowed today. It is the remaining target
 * spread over the days left, so a 1,000-recipient campaign over a month sends
 * a small daily slice instead of the whole audience at once. It never drops
 * below the daily allowance (10) or below one while the campaign is running.
 */
export function calculateDailyQuota(input: {
  target: number;
  reached: number;
  endsAt: string | null;
  /** Snapshot from the order; defaults to the platform allowance. */
  allowance?: number;
  now?: Date;
}) {
  const target = Math.max(0, Math.trunc(Number(input.target) || 0));
  const reached = Math.max(0, Math.trunc(Number(input.reached) || 0));
  const remaining = Math.max(0, target - reached);
  if (remaining === 0) return 0;
  const allowance = Math.max(
    1,
    Math.trunc(Number(input.allowance) || MIN_DAILY_DELIVERIES),
  );
  const now = input.now || new Date();
  const end = input.endsAt ? Date.parse(input.endsAt) : Number.NaN;
  const pacing = Number.isFinite(end)
    ? Math.max(1, Math.ceil(remaining / Math.min(Math.max(1, Math.ceil((end - now.getTime()) / 86_400_000)), 365)))
    : remaining;
  // The allowance is a floor, never a cap: a campaign that needs more than ten
  // deliveries a day to honour its purchased window keeps its pacing.
  return Math.min(remaining, Math.max(allowance, pacing));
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
