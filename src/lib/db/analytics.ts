import 'server-only';

import { all } from '@/lib/db/client';
import { parseSummary } from '@/lib/db/submissions';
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

  const rows = await all<{
    id: string;
    title: string;
    status: SubmissionStatus;
    submitted_at: string;
    distribution_summary: string;
  }>(
    `SELECT a.id, a.title, s.status, s.submitted_at, s.distribution_summary
       FROM advertisement_submissions s JOIN advertisements a ON a.id = s.advertisement_id
      WHERE a.owner_id = ? AND s.submitted_at >= ?
      ORDER BY s.submitted_at ASC`,
    [ownerId, since.toISOString()],
  );

  const totals: Record<SubmissionStatus | 'sent' | 'delivered' | 'read' | 'statusViews', number> = {
    draft: 0,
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

  for (const row of rows) {
    totals[row.status] = (totals[row.status] || 0) + 1;
    const summary = parseSummary(row.distribution_summary);
    totals.sent += Number(summary.sent) || 0;
    totals.delivered += Number(summary.delivered) || 0;
    totals.read += Number(summary.read) || 0;
    totals.statusViews += Number(summary.statusViews) || 0;

    const day = row.submitted_at.slice(0, 10);
    const entry = daily.get(day) || { submitted: 0, published: 0 };
    entry.submitted += 1;
    if (row.status === 'published') entry.published += 1;
    daily.set(day, entry);

    const ad = top.get(row.id) || { id: row.id, title: row.title, sent: 0, submitted: 0 };
    ad.sent += Number(summary.sent) || 0;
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
