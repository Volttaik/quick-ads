import 'server-only';

import { ApiError } from '@/lib/api';
import { all, one } from '@/lib/db/client';
import {
  CAMPAIGN_TIMEZONE,
  calculateDailyQuota,
  listCampaignEvents,
  utcDayStart,
} from '@/lib/db/campaigns';
import { countEligibleContacts } from '@/lib/db/contacts';
import { maskPhone } from '@/lib/sms/phone';
import type {
  AdCampaign,
  CampaignDay,
  CampaignRecipient,
  CampaignReport,
  CampaignStatus,
  CampaignTimelineEvent,
  SmsMessageStatus,
} from '@/lib/types';

type ReportOrderRow = {
  package_name: string | null;
  target_reach: number | null;
  daily_delivery_allowance: number | null;
  duration_days: number | null;
  starts_at: string | null;
  ends_at: string | null;
  campaign_status: string | null;
  paid_at: string | null;
  status: string | null;
  created_at: string;
  submitted_at: string | null;
  available_at: string | null;
  submission_status: string | null;
  batch_number: number | null;
  last_batch_at: string | null;
};

type TotalsRow = {
  sent: number;
  delivered: number;
  failed: number;
  pending: number;
  unknown: number;
  pages: number;
  cost_kobo: number;
};

type DayRow = { day: string; total: number };

const SUCCESS = "('submitted', 'accepted', 'delivered')";

function number(value: unknown) {
  return Number(value) || 0;
}

function dayLabel(date: string) {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString('en-NG', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function daySeries(
  start: Date,
  end: Date,
  maps: { sent: Map<string, number>; delivered: Map<string, number>; failed: Map<string, number>; clicks: Map<string, number> },
) {
  const days: CampaignDay[] = [];
  const cursor = new Date(start);
  while (cursor <= end && days.length < 120) {
    const key = cursor.toISOString().slice(0, 10);
    days.push({
      date: key,
      label: dayLabel(key),
      sent: maps.sent.get(key) || 0,
      delivered: maps.delivered.get(key) || 0,
      failed: maps.failed.get(key) || 0,
      clicks: maps.clicks.get(key) || 0,
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

function eventTitle(type: string) {
  switch (type) {
    case 'campaign_activated':
      return 'Campaign activated';
    case 'batch_sent':
      return 'SMS batch submitted';
    case 'batch_failed':
      return 'SMS batch failed';
    case 'batch_scheduled':
      return 'Next batch scheduled';
    case 'campaign_completed':
      return 'Campaign completed';
    case 'campaign_expired':
      return 'Campaign period ended';
    case 'campaign_failed':
      return 'Campaign stopped';
    case 'advertisement_paused':
      return 'Advertisement paused';
    case 'advertisement_resumed':
      return 'Advertisement resumed';
    default:
      return 'Campaign activity';
  }
}

function parseMetadata(raw: string): Record<string, unknown> {
  try {
    const value = JSON.parse(raw || '{}');
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function eventDescription(type: string, metadata: Record<string, unknown>) {
  if (type === 'batch_sent' || type === 'batch_failed') {
    const sent = Number(metadata.sent) || 0;
    const failed = Number(metadata.failed) || 0;
    return `${sent} SMS message${sent === 1 ? '' : 's'} submitted${failed ? `, ${failed} failed` : ''}.`;
  }
  if (type === 'batch_scheduled') {
    const at = typeof metadata.availableAt === 'string' ? new Date(metadata.availableAt) : null;
    return at && !Number.isNaN(at.getTime())
      ? `Next batch scheduled for ${at.toLocaleString('en-NG', { timeZone: CAMPAIGN_TIMEZONE })}.`
      : 'Next batch scheduled.';
  }
  if (type === 'campaign_activated') {
    const days = Number(metadata.durationDays) || 0;
    return days
      ? `Paid campaign activated for ${days} day${days === 1 ? '' : 's'} of SMS distribution.`
      : 'Paid campaign activated.';
  }
  if (type === 'campaign_completed' || type === 'campaign_expired') {
    const reached = Number(metadata.uniqueReached) || 0;
    const target = Number(metadata.target) || 0;
    const shortfall = Number(metadata.shortfall) || 0;
    return target
      ? `${reached} unique recipient${reached === 1 ? '' : 's'} reached of a ${target} target${shortfall ? ` — ${shortfall} shortfall recorded` : ''}.`
      : `${reached} unique recipient${reached === 1 ? '' : 's'} reached.`;
  }
  if (type === 'campaign_failed') {
    return String(metadata.reason || 'Distribution could not continue.');
  }
  if (type === 'advertisement_paused' || type === 'advertisement_resumed') {
    return type === 'advertisement_paused'
      ? 'Distribution is paused. The next batch will not be claimed until the advertisement is resumed.'
      : 'Distribution resumed. The next batch is eligible for the normal schedule.';
  }
  return '';
}

export async function getCampaignReport(input: {
  ownerId: string;
  advertisementId: string;
  page?: number;
  pageSize?: number;
}): Promise<CampaignReport> {
  const order = await one<ReportOrderRow>(
    `SELECT o.package_name, o.target_reach, o.daily_delivery_allowance,
            o.duration_days, o.starts_at, o.ends_at,
            o.campaign_status, o.paid_at, o.status,
            a.created_at, s.submitted_at, s.available_at,
            s.batch_number, s.last_batch_at,
            s.status AS submission_status
       FROM advertisements a
       LEFT JOIN advertisement_orders o ON o.advertisement_id = a.id
       LEFT JOIN advertisement_submissions s ON s.advertisement_id = a.id
      WHERE a.id = ? AND a.owner_id = ?`,
    [input.advertisementId, input.ownerId],
  );
  if (!order) throw new ApiError(404, 'Advertisement not found.');

  const totals = await one<TotalsRow>(
    `SELECT
       COALESCE(SUM(CASE WHEN status IN ${SUCCESS} THEN 1 ELSE 0 END), 0) AS sent,
       COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered,
       COALESCE(SUM(CASE WHEN status IN ('failed','rejected') THEN 1 ELSE 0 END), 0) AS failed,
       COALESCE(SUM(CASE WHEN status IN ('queued','submitting') THEN 1 ELSE 0 END), 0) AS pending,
       COALESCE(SUM(CASE WHEN status = 'unknown' THEN 1 ELSE 0 END), 0) AS unknown,
       COALESCE(SUM(pages), 0) AS pages,
       COALESCE(SUM(cost_kobo), 0) AS cost_kobo
     FROM sms_messages WHERE advertisement_id = ?`,
    [input.advertisementId],
  );

  const reachedRow = await one<{ total: number }>(
    `SELECT COUNT(DISTINCT phone) AS total FROM sms_messages
      WHERE advertisement_id = ? AND status IN ${SUCCESS}`,
    [input.advertisementId],
  );
  const clickRow = await one<{ total: number }>(
    'SELECT COUNT(*) AS total FROM advertisement_clicks WHERE advertisement_id = ?',
    [input.advertisementId],
  );

  const eligibleRemaining = await countEligibleContacts(input.advertisementId);
  const target = number(order.target_reach);
  const reached = number(reachedRow?.total);
  const totalSent = number(totals?.sent);
  const delivered = number(totals?.delivered);
  const failed = number(totals?.failed);
  const pending = number(totals?.pending);
  const unknown = number(totals?.unknown);
  const pages = number(totals?.pages);
  const costKobo = number(totals?.cost_kobo);
  const clicks = number(clickRow?.total);
  const durationDays = number(order.duration_days) || 0;

  let status: CampaignStatus | null = (order.campaign_status as CampaignStatus) || null;
  if (status === 'active' && order.ends_at && Date.parse(order.ends_at) <= Date.now()) {
    status = 'expired';
  }
  const campaignOpen =
    status !== 'expired' &&
    status !== 'completed' &&
    status !== 'failed' &&
    (!order.ends_at || Date.parse(order.ends_at) > Date.now());

  const today = utcDayStart();
  const yesterday = new Date(today);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const campaignStart = order.starts_at
    ? utcDayStart(new Date(order.starts_at))
    : utcDayStart(new Date(order.created_at));
  const windowStart = new Date(Math.max(campaignStart.getTime(), today.getTime() - 29 * 86_400_000));
  const windowStartIso = windowStart.toISOString();
  const todayIso = today.toISOString();
  const yesterdayIso = yesterday.toISOString();

  const sentDays = await all<DayRow>(
    `SELECT substr(submitted_at, 1, 10) AS day, COUNT(*) AS total
       FROM sms_messages
      WHERE advertisement_id = ? AND status IN ${SUCCESS} AND submitted_at >= ?
      GROUP BY day`,
    [input.advertisementId, windowStartIso],
  );
  const deliveredDays = await all<DayRow>(
    `SELECT substr(delivered_at, 1, 10) AS day, COUNT(*) AS total
       FROM sms_messages
      WHERE advertisement_id = ? AND status = 'delivered' AND delivered_at >= ?
      GROUP BY day`,
    [input.advertisementId, windowStartIso],
  );
  const failedDays = await all<DayRow>(
    `SELECT substr(COALESCE(delivered_at, submitted_at, created_at), 1, 10) AS day, COUNT(*) AS total
       FROM sms_messages
      WHERE advertisement_id = ? AND status IN ('failed','rejected')
        AND COALESCE(delivered_at, submitted_at, created_at) >= ?
      GROUP BY day`,
    [input.advertisementId, windowStartIso],
  );
  const clickDays = await all<DayRow>(
    `SELECT clicked_on AS day, COUNT(*) AS total
       FROM advertisement_clicks
      WHERE advertisement_id = ? AND clicked_on >= ?
      GROUP BY day`,
    [input.advertisementId, windowStartIso.slice(0, 10)],
  );

  const map = (rows: DayRow[]) => new Map(rows.map((row) => [row.day, number(row.total)]));
  const daily = daySeries(windowStart, today, {
    sent: map(sentDays),
    delivered: map(deliveredDays),
    failed: map(failedDays),
    clicks: map(clickDays),
  });

  const sentTodayRow = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM sms_messages
      WHERE advertisement_id = ? AND status IN ${SUCCESS} AND submitted_at >= ?`,
    [input.advertisementId, todayIso],
  );
  const sentYesterdayRow = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM sms_messages
      WHERE advertisement_id = ? AND status IN ${SUCCESS} AND submitted_at >= ? AND submitted_at < ?`,
    [input.advertisementId, yesterdayIso, todayIso],
  );

  const pageSize = Math.min(Math.max(Math.trunc(input.pageSize || 20), 1), 50);
  const page = Math.max(1, Math.trunc(input.page || 1));
  const recipientRows = await all<{
    status: SmsMessageStatus;
    phone: string;
    display_name: string | null;
    submitted_at: string | null;
    delivered_at: string | null;
    pages: number;
    clicked: number;
  }>(
    `SELECT d.status, d.phone, c.display_name, d.submitted_at, d.delivered_at, d.pages,
            EXISTS (
              SELECT 1 FROM advertisement_clicks cl
               WHERE cl.advertisement_id = d.advertisement_id
                 AND cl.recipient_id = d.contact_id
            ) AS clicked
       FROM sms_messages d
       LEFT JOIN sms_contacts c ON c.id = d.contact_id
      WHERE d.advertisement_id = ? AND d.status IN ${SUCCESS}
      ORDER BY d.submitted_at DESC, d.created_at DESC
      LIMIT ? OFFSET ?`,
    [input.advertisementId, pageSize, (page - 1) * pageSize],
  );
  const recipients: CampaignRecipient[] = recipientRows.map((row) => ({
    name: (row.display_name || '').trim() || 'Recipient',
    maskedPhone: maskPhone(row.phone),
    status: row.status,
    sentAt: row.submitted_at,
    deliveredAt: row.delivered_at,
    pages: number(row.pages),
    clicked: Boolean(row.clicked),
  }));

  const eventRows = await listCampaignEvents(input.advertisementId, 60);
  let timeline: CampaignTimelineEvent[] = eventRows
    .map((row) => {
      const metadata = parseMetadata(row.metadata);
      return {
        type: row.event_type,
        at: row.created_at,
        title: eventTitle(row.event_type),
        description: eventDescription(row.event_type, metadata),
      };
    })
    .reverse();
  if (timeline.length === 0) {
    const activatedAt = order.paid_at || order.submitted_at || order.created_at;
    if (activatedAt) {
      timeline.push({
        type: 'campaign_activated',
        at: activatedAt,
        title: 'Campaign activated',
        description: order.paid_at
          ? 'Payment verified and SMS distribution started.'
          : 'Advertisement submitted for SMS distribution.',
      });
    }
    for (const day of daily) {
      if (!day.sent) continue;
      timeline.push({
        type: 'batch_sent',
        at: `${day.date}T12:00:00.000Z`,
        title: 'SMS batch submitted',
        description: `${day.sent} message${day.sent === 1 ? '' : 's'} sent.`,
      });
    }
  }

  const campaign: AdCampaign = {
    status,
    startsAt: order.starts_at,
    endsAt: order.ends_at,
    durationDays,
    targetReach: target,
    uniqueReached: reached,
    remaining: Math.max(0, target - reached),
    sentToday: number(sentTodayRow?.total),
    progress: target > 0 ? Math.min(100, Math.round((reached / target) * 100)) : 0,
    shortfall: target > 0 ? Math.max(0, target - reached) : 0,
    dailyQuota:
      target > 0 && campaignOpen
        ? calculateDailyQuota({
            target,
            reached,
            endsAt: order.ends_at,
            allowance: Number(order.daily_delivery_allowance) || undefined,
          })
        : 0,
    currentBatch: number(order.batch_number),
    batchSize: 100,
    lastBatchAt: order.last_batch_at || null,
    nextBatchAt:
      order.available_at && Date.parse(order.available_at) > Date.now()
        ? order.available_at
        : null,
    estimatedRemainingSeconds:
      target > 0 ? Math.ceil(Math.max(0, target - reached) / 100) * 60 : 0,
  };

  return {
    campaign,
    packageName: order.package_name || '',
    sentToday: campaign.sentToday,
    sentYesterday: number(sentYesterdayRow?.total),
    totalSent,
    delivered,
    failed,
    pending,
    unknown,
    pages,
    costKobo,
    deliveryRate: totalSent > 0 ? Math.round((delivered / totalSent) * 1000) / 10 : 0,
    clicks,
    eligibleRemaining,
    nextBatchAt:
      order.submission_status !== 'published' &&
      order.submission_status !== 'failed' &&
      order.submission_status !== 'cancelled' &&
      order.available_at &&
      Date.parse(order.available_at) > Date.now()
        ? order.available_at
        : null,
    daily,
    timeline: timeline.slice(-40),
    recipients: {
      items: recipients,
      page,
      pageSize,
      total: reached,
      hasMore: page * pageSize < reached,
    },
    timezone: CAMPAIGN_TIMEZONE,
    generatedAt: new Date().toISOString(),
  };
}
