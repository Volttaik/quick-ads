import 'server-only';

import { all, one } from '@/lib/db/client';
import type { SubmissionStatus } from '@/lib/types';

export type OwnerAnalytics = {
  days: number;
  totalSubmitted: number;
  pending: number;
  processing: number;
  published: number;
  failed: number;
  totalSent: number;
  totalDelivered: number;
  totalRead: number;
  totalStatusViews: number;
  activity: { day: string; submitted: number; published: number }[];
  topAds: { id: string; title: string; sent: number; submitted: number }[];
};

export async function getOwnerAnalytics(ownerId: string, days: number): Promise<OwnerAnalytics> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));

  const deliveryTotals = await one<{ sent: number; delivered: number; read: number; status_views: number }>(
    `SELECT
      COALESCE(SUM(CASE WHEN d.status IN ('sent', 'delivered', 'read') THEN 1 ELSE 0 END), 0) AS sent,
      COALESCE(SUM(CASE WHEN d.status IN ('delivered', 'read') THEN 1 ELSE 0 END), 0) AS delivered,
      COALESCE(SUM(CASE WHEN d.read_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS read,
      COALESCE(SUM(CASE WHEN d.viewed_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS status_views
     FROM advertisement_distributions d JOIN advertisements a ON a.id = d.advertisement_id
    WHERE a.owner_id = ? AND d.sent_at >= ?`,
    [ownerId, since.toISOString()],
  );

  const perAd = await all<{ advertisement_id: string; sent: number }>(
    `SELECT d.advertisement_id, COUNT(*) AS sent
       FROM advertisement_distributions d JOIN advertisements a ON a.id = d.advertisement_id
      WHERE a.owner_id = ? AND d.sent_at >= ? AND d.status IN ('sent', 'delivered', 'read')
      GROUP BY d.advertisement_id`,
    [ownerId, since.toISOString()],
  );
  const sentByAd = new Map(perAd.map((row) => [row.advertisement_id, Number(row.sent) || 0]));

  const rows = await all<{
    id: string;
    title: string;
    status: SubmissionStatus;
    submitted_at: string;
  }>(
    `SELECT a.id, a.title, s.status, s.submitted_at
       FROM advertisement_submissions s JOIN advertisements a ON a.id = s.advertisement_id
      WHERE a.owner_id = ? AND s.submitted_at >= ?
      ORDER BY s.submitted_at ASC`,
    [ownerId, since.toISOString()],
  );

  const totals: Record<SubmissionStatus | 'sent' | 'delivered' | 'read' | 'statusViews', number> = {
    draft: 0,
    awaiting_payment: 0,
    pending: 0,
    processing: 0,
    published: 0,
    failed: 0,
    cancelled: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    statusViews: 0,
  };
  const daily = new Map<string, { submitted: number; published: number }>();
  const top = new Map<string, { id: string; title: string; sent: number; submitted: number }>();

  totals.sent = Number(deliveryTotals?.sent) || 0;
  totals.delivered = Number(deliveryTotals?.delivered) || 0;
  totals.read = Number(deliveryTotals?.read) || 0;
  totals.statusViews = Number(deliveryTotals?.status_views) || 0;

  for (const row of rows) {
    totals[row.status] = (totals[row.status] || 0) + 1;

    const day = row.submitted_at.slice(0, 10);
    const entry = daily.get(day) || { submitted: 0, published: 0 };
    entry.submitted += 1;
    if (row.status === 'published') entry.published += 1;
    daily.set(day, entry);

    const ad = top.get(row.id) || { id: row.id, title: row.title, sent: 0, submitted: 0 };
    ad.sent = sentByAd.get(row.id) || 0;
    ad.submitted += 1;
    top.set(row.id, ad);
  }

  const activity = Array.from({ length: days }, (_, index) => {
    const date = new Date(since);
    date.setUTCDate(since.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    const row = daily.get(key);
    return {
      day: date.toLocaleDateString('en-NG', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      submitted: row?.submitted ?? 0,
      published: row?.published ?? 0,
    };
  });

  return {
    days,
    totalSubmitted: rows.length,
    pending: totals.pending,
    processing: totals.processing,
    published: totals.published,
    failed: totals.failed,
    totalSent: totals.sent,
    totalDelivered: totals.delivered,
    totalRead: totals.read,
    totalStatusViews: totals.statusViews,
    activity,
    topAds: [...top.values()].sort((a, b) => b.sent - a.sent).slice(0, 5),
  };
}
