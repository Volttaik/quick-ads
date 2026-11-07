import 'server-only';

import { all, one } from '@/lib/db/client';
import { listAds } from '@/lib/db/ads';
import { parseSummary } from '@/lib/db/submissions';
import type { DashboardStats } from '@/lib/types';

export async function getDashboardStats(ownerId: string): Promise<DashboardStats> {
  const [counts, summaries, activityRows, ads] = await Promise.all([
    one<{
      total: number;
      pending: number;
      processing: number;
      published: number;
      failed: number;
      cancelled: number;
    }>(
      `SELECT COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN s.status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
        COALESCE(SUM(CASE WHEN s.status = 'processing' THEN 1 ELSE 0 END), 0) AS processing,
        COALESCE(SUM(CASE WHEN s.status = 'published' THEN 1 ELSE 0 END), 0) AS published,
        COALESCE(SUM(CASE WHEN s.status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
        COALESCE(SUM(CASE WHEN s.status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled
       FROM advertisements a
       LEFT JOIN advertisement_submissions s ON s.advertisement_id = a.id
       WHERE a.owner_id = ? AND a.status != 'archived'`,
      [ownerId],
    ),
    all<{ distribution_summary: string }>(
      `SELECT s.distribution_summary FROM advertisement_submissions s
       JOIN advertisements a ON a.id = s.advertisement_id WHERE a.owner_id = ?`,
      [ownerId],
    ),
    all<{ day: string; submitted: number; published: number }>(
      `SELECT substr(s.submitted_at, 1, 10) AS day, COUNT(*) AS submitted,
        COALESCE(SUM(CASE WHEN s.status = 'published' THEN 1 ELSE 0 END), 0) AS published
       FROM advertisement_submissions s JOIN advertisements a ON a.id = s.advertisement_id
       WHERE a.owner_id = ? AND s.submitted_at >= ?
       GROUP BY day ORDER BY day ASC`,
      [ownerId, new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10)],
    ),
    listAds(ownerId),
  ]);

  let totalSent = 0;
  let totalDelivered = 0;
  let totalRead = 0;
  let totalStatusViews = 0;
  let totalReached = 0;
  for (const row of summaries) {
    const summary = parseSummary(row.distribution_summary);
    totalSent += Number(summary.sent) || 0;
    totalDelivered += Number(summary.delivered) || 0;
    totalRead += Number(summary.read) || 0;
    totalStatusViews += Number(summary.statusViews) || 0;
    totalReached += Number(summary.reached) || 0;
  }

  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - 6);
  const byDay = new Map(activityRows.map((row) => [row.day, row]));
  const activity = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(since);
    date.setUTCDate(since.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    const row = byDay.get(key);
    return {
      day: date.toLocaleDateString('en-NG', { weekday: 'short', timeZone: 'UTC' }),
      submitted: Number(row?.submitted) || 0,
      published: Number(row?.published) || 0,
    };
  });

  return {
    totalAds: Number(counts?.total) || 0,
    pendingAds: Number(counts?.pending) || 0,
    processingAds: Number(counts?.processing) || 0,
    publishedAds: Number(counts?.published) || 0,
    failedAds: Number(counts?.failed) || 0,
    cancelledAds: Number(counts?.cancelled) || 0,
    totalSent,
    totalDelivered,
    totalRead,
    totalStatusViews,
    totalReached,
    activity,
    recentSubmissions: ads.filter((ad) => ad.submissionStatus !== 'draft').slice(0, 5),
  };
}
