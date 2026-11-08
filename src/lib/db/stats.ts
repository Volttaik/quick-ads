import 'server-only';

import { all, one } from '@/lib/db/client';
import { listAds } from '@/lib/db/ads';
import type { DashboardStats } from '@/lib/types';

export async function getDashboardStats(ownerId: string): Promise<DashboardStats> {
  const [counts, awaitingPayment, deliveryTotals, activityRows, ads] = await Promise.all([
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
    one<{ awaiting: number }>(
      `SELECT COUNT(*) AS awaiting
         FROM advertisements a
         JOIN advertisement_orders o ON o.advertisement_id = a.id
        WHERE a.owner_id = ? AND a.status != 'archived' AND o.status != 'successful'`,
      [ownerId],
    ),
    one<{
      sent: number;
      delivered: number;
      failed: number;
      pending: number;
      recipients: number;
      pages: number;
      cost_kobo: number;
    }>(
      `SELECT
        COALESCE(SUM(CASE WHEN m.status IN ('submitted','accepted','delivered') THEN 1 ELSE 0 END), 0) AS sent,
        COALESCE(SUM(CASE WHEN m.status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered,
        COALESCE(SUM(CASE WHEN m.status IN ('failed','rejected') THEN 1 ELSE 0 END), 0) AS failed,
        COALESCE(SUM(CASE WHEN m.status IN ('queued','submitting') THEN 1 ELSE 0 END), 0) AS pending,
        COUNT(DISTINCT CASE WHEN m.status IN ('submitted','accepted','delivered') THEN m.phone END) AS recipients,
        COALESCE(SUM(m.pages), 0) AS pages,
        COALESCE(SUM(m.cost_kobo), 0) AS cost_kobo
       FROM sms_messages m
       JOIN advertisements a ON a.id = m.advertisement_id
      WHERE a.owner_id = ? AND a.archived_at IS NULL`,
      [ownerId],
    ),
    all<{ day: string; submitted: number; published: number }>(
      `SELECT substr(s.submitted_at, 1, 10) AS day, COUNT(*) AS submitted,
        COALESCE(SUM(CASE WHEN s.status = 'published' THEN 1 ELSE 0 END), 0) AS published
       FROM advertisement_submissions s JOIN advertisements a ON a.id = s.advertisement_id
       WHERE a.owner_id = ? AND a.archived_at IS NULL AND s.submitted_at >= ?
       GROUP BY day ORDER BY day ASC`,
      [ownerId, new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10)],
    ),
    listAds(ownerId),
  ]);

  const totalSent = Number(deliveryTotals?.sent) || 0;
  const totalDelivered = Number(deliveryTotals?.delivered) || 0;
  const totalFailed = Number(deliveryTotals?.failed) || 0;
  const totalPending = Number(deliveryTotals?.pending) || 0;
  const totalRecipients = Number(deliveryTotals?.recipients) || 0;
  const totalPages = Number(deliveryTotals?.pages) || 0;
  const totalCostKobo = Number(deliveryTotals?.cost_kobo) || 0;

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
    awaitingPaymentAds: Number(awaitingPayment?.awaiting) || 0,
    totalSent,
    totalDelivered,
    totalFailed,
    totalPending,
    totalRecipients,
    totalPages,
    totalCostKobo,
    deliveryRate: totalSent > 0 ? Math.round((totalDelivered / totalSent) * 1000) / 10 : 0,
    activity,
    recentSubmissions: ads.filter((ad) => ad.submissionStatus !== 'draft').slice(0, 5),
  };
}
