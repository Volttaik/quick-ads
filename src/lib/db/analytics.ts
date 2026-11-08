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
  totalFailed: number;
  totalPages: number;
  totalCostKobo: number;
  deliveryRate: number;
  activity: { day: string; submitted: number; published: number }[];
  topAds: { id: string; title: string; sent: number; submitted: number }[];
};

export async function getOwnerAnalytics(ownerId: string, days: number): Promise<OwnerAnalytics> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));

  const deliveryTotals = await one<{
    sent: number;
    delivered: number;
    failed: number;
    pages: number;
    cost_kobo: number;
  }>(
    `SELECT
      COALESCE(SUM(CASE WHEN m.status IN ('submitted','accepted','delivered') THEN 1 ELSE 0 END), 0) AS sent,
      COALESCE(SUM(CASE WHEN m.status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered,
      COALESCE(SUM(CASE WHEN m.status IN ('failed','rejected') THEN 1 ELSE 0 END), 0) AS failed,
      COALESCE(SUM(m.pages), 0) AS pages,
      COALESCE(SUM(m.cost_kobo), 0) AS cost_kobo
     FROM sms_messages m JOIN advertisements a ON a.id = m.advertisement_id
    WHERE a.owner_id = ? AND a.archived_at IS NULL AND m.created_at >= ?`,
    [ownerId, since.toISOString()],
  );

  const perAd = await all<{ advertisement_id: string; sent: number }>(
    `SELECT m.advertisement_id, COUNT(*) AS sent
       FROM sms_messages m JOIN advertisements a ON a.id = m.advertisement_id
      WHERE a.owner_id = ? AND a.archived_at IS NULL AND m.created_at >= ? AND m.status IN ('submitted','accepted','delivered')
      GROUP BY m.advertisement_id`,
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
      WHERE a.owner_id = ? AND a.archived_at IS NULL AND s.submitted_at >= ?
      ORDER BY s.submitted_at ASC`,
    [ownerId, since.toISOString()],
  );

  const totals: Record<SubmissionStatus, number> = {
    draft: 0,
    awaiting_payment: 0,
    pending: 0,
    processing: 0,
    published: 0,
    failed: 0,
    cancelled: 0,
  };
  const daily = new Map<string, { submitted: number; published: number }>();
  const top = new Map<string, { id: string; title: string; sent: number; submitted: number }>();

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

  const totalSent = Number(deliveryTotals?.sent) || 0;
  const totalDelivered = Number(deliveryTotals?.delivered) || 0;

  return {
    days,
    totalSubmitted: rows.length,
    pending: totals.pending,
    processing: totals.processing,
    published: totals.published,
    failed: totals.failed,
    totalSent,
    totalDelivered,
    totalFailed: Number(deliveryTotals?.failed) || 0,
    totalPages: Number(deliveryTotals?.pages) || 0,
    totalCostKobo: Number(deliveryTotals?.cost_kobo) || 0,
    deliveryRate: totalSent > 0 ? Math.round((totalDelivered / totalSent) * 1000) / 10 : 0,
    activity,
    topAds: [...top.values()].sort((a, b) => b.sent - a.sent).slice(0, 5),
  };
}
