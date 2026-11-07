import 'server-only';

import { ApiError } from '@/lib/api';
import { all, one } from '@/lib/db/client';
import {
  CAMPAIGN_TIMEZONE,
  calculateDailyQuota,
  listCampaignEvents,
  utcDayStart,
} from '@/lib/db/campaigns';
import { lagosDayStart } from '@/lib/db/eligibility';
import { getWhatsAppSettings } from '@/lib/db/whatsapp-settings';
import type {
  AdCampaign,
  CampaignDay,
  CampaignRecipient,
  CampaignReport,
  CampaignStatus,
  CampaignTimelineEvent,
} from '@/lib/types';

type ReportOrderRow = {
  package_name: string | null;
  target_reach: number | null;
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
};

type TotalsRow = {
  recipient_sent: number;
  group_sent: number;
  status_sent: number;
  delivered: number;
  read_count: number;
  status_views: number;
};

type DayRow = { day: string; total: number };

const SUCCESS = "('sent', 'delivered', 'read')";

function number(value: unknown) {
  return Number(value) || 0;
}

/** Never turn a phone-like WhatsApp push name into a customer-visible name. */
function recipientName(value: string | null) {
  const name = (value || '').trim();
  if (!name || name.includes('@') || /^[+\d][\d\s().-]{6,}$/.test(name)) {
    return 'WhatsApp user';
  }
  return name;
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
  maps: { sent: Map<string, number>; delivered: Map<string, number>; read: Map<string, number>; clicks: Map<string, number> },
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
      read: maps.read.get(key) || 0,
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
      return 'Distribution batch sent';
    case 'batch_failed':
      return 'Distribution batch failed';
    case 'batch_scheduled':
      return 'Next distribution scheduled';
    case 'campaign_completed':
      return 'Campaign completed';
    case 'campaign_expired':
      return 'Campaign period ended';
    case 'campaign_failed':
      return 'Campaign stopped';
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
    const skipped = Number(metadata.skipped) || 0;
    return `${sent} message${sent === 1 ? '' : 's'} sent${failed ? `, ${failed} failed` : ''}${skipped ? `, ${skipped} skipped` : ''}.`;
  }
  if (type === 'batch_scheduled') {
    const at = typeof metadata.availableAt === 'string' ? new Date(metadata.availableAt) : null;
    return at && !Number.isNaN(at.getTime())
      ? `Next batch scheduled for ${at.toLocaleString('en-NG', { timeZone: CAMPAIGN_TIMEZONE })}.`
      : 'Next batch scheduled.';
  }
  if (type === 'campaign_activated') {
    const days = Number(metadata.durationDays) || 0;
    return days ? `Paid campaign activated for ${days} day${days === 1 ? '' : 's'} of distribution.` : 'Paid campaign activated.';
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
  return '';
}

export async function getCampaignReport(input: {
  ownerId: string;
  advertisementId: string;
  page?: number;
  pageSize?: number;
}): Promise<CampaignReport> {
  // Advertisements distributed before paid campaigns have no order but still
  // deserve an honest report from their delivery records.
  const order = await one<ReportOrderRow>(
    `SELECT o.package_name, o.target_reach, o.duration_days, o.starts_at, o.ends_at,
            o.campaign_status, o.paid_at, o.status,
            a.created_at, s.submitted_at, s.available_at,
            s.status AS submission_status
       FROM advertisements a
       LEFT JOIN advertisement_orders o ON o.advertisement_id = a.id
       LEFT JOIN advertisement_submissions s ON s.advertisement_id = a.id
      WHERE a.id = ? AND a.owner_id = ?`,
    [input.advertisementId, input.ownerId],
  );
  if (!order) {
    throw new ApiError(404, 'Advertisement not found.');
  }

  const totals = await one<TotalsRow>(
    `SELECT
       COALESCE(SUM(CASE WHEN destination_type = 'recipient' AND status IN ${SUCCESS} THEN 1 ELSE 0 END), 0) AS recipient_sent,
       COALESCE(SUM(CASE WHEN destination_type = 'group' AND status IN ${SUCCESS} THEN 1 ELSE 0 END), 0) AS group_sent,
       COALESCE(SUM(CASE WHEN destination_type = 'status' AND status IN ${SUCCESS} THEN 1 ELSE 0 END), 0) AS status_sent,
       COALESCE(SUM(CASE WHEN destination_type = 'recipient' AND delivered_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS delivered,
       COALESCE(SUM(CASE WHEN destination_type = 'recipient' AND read_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS read_count,
       COALESCE(SUM(CASE WHEN viewed_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS status_views
     FROM advertisement_distributions WHERE advertisement_id = ?`,
    [input.advertisementId],
  );

  const reachedRow = await one<{ total: number }>(
    `SELECT COUNT(DISTINCT destination_address) AS total
       FROM advertisement_distributions
      WHERE advertisement_id = ? AND destination_type = 'recipient'
        AND status IN ${SUCCESS}`,
    [input.advertisementId],
  );
  const clickRow = await one<{ total: number }>(
    'SELECT COUNT(*) AS total FROM advertisement_clicks WHERE advertisement_id = ?',
    [input.advertisementId],
  );

  // "Eligible now" uses the same persisted delivery history and the same
  // Lagos-day / rolling-seven-day frequency limits as the bot. It is a live
  // count, not the campaign target, so a customer can see whether the next
  // batch has anywhere legitimate to go.
  const settings = await getWhatsAppSettings();
  const weekCutoff = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const todayCutoff = lagosDayStart().toISOString();
  const eligibleRow = await one<{ total: number }>(
    `SELECT COUNT(*) AS total
       FROM whatsapp_audience w
      WHERE w.consent_status = 'subscribed'
        AND w.approval_status = 'approved'
        AND NOT EXISTS (
          SELECT 1 FROM advertisement_distributions d
           WHERE d.advertisement_id = ?
             AND d.destination_type = 'recipient'
             AND d.status IN ${SUCCESS}
             AND (d.recipient_id = w.id OR (d.recipient_id IS NULL AND d.destination_address = w.phone))
        )
        AND (
          ? <= 0 OR (
            SELECT COUNT(*) FROM advertisement_distributions today
             WHERE today.destination_type = 'recipient'
               AND today.status IN ${SUCCESS}
               AND today.sent_at >= ?
               AND (today.recipient_id = w.id OR (today.recipient_id IS NULL AND today.destination_address = w.phone))
          ) < ?
        )
        AND (
          SELECT COUNT(*) FROM advertisement_distributions week
           WHERE week.destination_type = 'recipient'
             AND week.status IN ${SUCCESS}
             AND week.sent_at >= ?
             AND (week.recipient_id = w.id OR (week.recipient_id IS NULL AND week.destination_address = w.phone))
        ) < ?`,
    [
      input.advertisementId,
      settings.dailyAdLimit,
      todayCutoff,
      settings.dailyAdLimit,
      weekCutoff,
      settings.weeklyAdLimit,
    ],
  );

  const target = number(order.target_reach);
  const reached = number(reachedRow?.total);
  const totalSent = number(totals?.recipient_sent);
  const delivered = number(totals?.delivered);
  const read = number(totals?.read_count);
  const clicks = number(clickRow?.total);
  const durationDays = number(order.duration_days) || 0;
  const statusViews = number(totals?.status_views);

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
  const windowStart = new Date(
    Math.max(campaignStart.getTime(), today.getTime() - 29 * 86_400_000),
  );
  const windowStartIso = windowStart.toISOString();
  const todayIso = today.toISOString();
  const yesterdayIso = yesterday.toISOString();

  const sentDays = await all<DayRow>(
    `SELECT substr(sent_at, 1, 10) AS day, COUNT(*) AS total
       FROM advertisement_distributions
      WHERE advertisement_id = ? AND destination_type = 'recipient'
        AND status IN ${SUCCESS} AND sent_at >= ?
      GROUP BY day`,
    [input.advertisementId, windowStartIso],
  );
  const deliveredDays = await all<DayRow>(
    `SELECT substr(delivered_at, 1, 10) AS day, COUNT(*) AS total
       FROM advertisement_distributions
      WHERE advertisement_id = ? AND destination_type = 'recipient'
        AND delivered_at IS NOT NULL AND delivered_at >= ?
      GROUP BY day`,
    [input.advertisementId, windowStartIso],
  );
  const readDays = await all<DayRow>(
    `SELECT substr(read_at, 1, 10) AS day, COUNT(*) AS total
       FROM advertisement_distributions
      WHERE advertisement_id = ? AND destination_type = 'recipient'
        AND read_at IS NOT NULL AND read_at >= ?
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
    read: map(readDays),
    clicks: map(clickDays),
  });

  const sentTodayRow = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM advertisement_distributions
      WHERE advertisement_id = ? AND destination_type = 'recipient'
        AND status IN ${SUCCESS} AND sent_at >= ?`,
    [input.advertisementId, todayIso],
  );
  const sentYesterdayRow = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM advertisement_distributions
      WHERE advertisement_id = ? AND destination_type = 'recipient'
        AND status IN ${SUCCESS} AND sent_at >= ? AND sent_at < ?`,
    [input.advertisementId, yesterdayIso, todayIso],
  );

  const pageSize = Math.min(Math.max(Math.trunc(input.pageSize || 20), 1), 50);
  const page = Math.max(1, Math.trunc(input.page || 1));
  // The recipient query only returns public profile fields. The internal JID
  // (destination_address) and message ids never leave the server.
  const recipientRows = await all<{
    status: CampaignRecipient['status'];
    sent_at: string | null;
    delivered_at: string | null;
    read_at: string | null;
    display_name: string | null;
    profile_picture_url: string | null;
    clicked: number;
  }>(
    `SELECT d.status, d.sent_at, d.delivered_at, d.read_at,
            w.display_name, w.profile_picture_url,
            EXISTS (
              SELECT 1 FROM advertisement_clicks c
               WHERE c.advertisement_id = d.advertisement_id
                 AND c.recipient_id = w.id
            ) AS clicked
       FROM advertisement_distributions d
       LEFT JOIN whatsapp_audience w ON w.id = COALESCE(
         d.recipient_id,
         (SELECT id FROM whatsapp_audience WHERE phone = d.destination_address LIMIT 1)
       )
      WHERE d.advertisement_id = ? AND d.destination_type = 'recipient'
        AND d.status IN ${SUCCESS}
      ORDER BY d.sent_at DESC, d.created_at DESC
      LIMIT ? OFFSET ?`,
    [input.advertisementId, pageSize, (page - 1) * pageSize],
  );
  const recipients = recipientRows.map((row) => ({
    name: recipientName(row.display_name),
    avatarUrl: row.profile_picture_url || '',
    status: row.status,
    sentAt: row.sent_at,
    deliveredAt: row.delivered_at,
    readAt: row.read_at,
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
  // Legacy campaigns predate campaign_events. Build an honest timeline from
  // their actual payment and delivery timestamps instead of showing nothing.
  if (timeline.length === 0) {
    const activatedAt = order.paid_at || order.submitted_at || order.created_at;
    if (activatedAt) {
      timeline.push({
        type: 'campaign_activated',
        at: activatedAt,
        title: 'Campaign activated',
        description: order.paid_at
          ? 'Payment verified and distribution started.'
          : 'Advertisement submitted for distribution.',
      });
    }
    for (const day of daily) {
      if (!day.sent) continue;
      timeline.push({
        type: 'batch_sent',
        at: `${day.date}T12:00:00.000Z`,
        title: 'Distribution batch sent',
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
        ? calculateDailyQuota({ target, reached, endsAt: order.ends_at })
        : 0,
  };
  return {
    campaign,
    packageName: order.package_name || '',
    sentToday: campaign.sentToday,
    sentYesterday: number(sentYesterdayRow?.total),
    totalSent,
    delivered,
    read,
    clicks,
    // Zero means no verifiable Status view was observed, which is different
    // from claiming that nobody viewed the Status post.
    statusViews: statusViews > 0 ? statusViews : null,
    eligibleRemaining: number(eligibleRow?.total),
    nextBatchAt:
      order.submission_status === 'pending' &&
      order.available_at &&
      Date.parse(order.available_at) > Date.now()
        ? order.available_at
        : null,
    channels: {
      recipients: totalSent,
      groups: number(totals?.group_sent),
      status: number(totals?.status_sent),
    },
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
