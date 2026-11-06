import 'server-only';

import { all, one } from '@/lib/db/client';

export type OwnerAnalytics = {
  days: number;
  totalAttempts: number;
  successful: number;
  delivered: number;
  failed: number;
  activity: { day: string; attempts: number; successful: number }[];
  byCategory: { name: string; value: number }[];
  topAds: { id: string; title: string; successful: number; attempted: number }[];
};

export async function getOwnerAnalytics(ownerId: string, days: number): Promise<OwnerAnalytics> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));

  const [totals, activityRows, categories, topRows] = await Promise.all([
    one<{ attempts: number; successful: number; delivered: number; failed: number }>(
      `SELECT
        COALESCE(SUM(cd.attempts), 0) AS attempts,
        COALESCE(SUM(CASE WHEN cd.status IN ('sent', 'delivered') THEN 1 ELSE 0 END), 0) AS successful,
        COALESCE(SUM(CASE WHEN cd.status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered,
        COALESCE(SUM(CASE WHEN cd.status = 'failed' THEN 1 ELSE 0 END), 0) AS failed
       FROM campaign_destinations cd JOIN campaigns c ON c.id = cd.campaign_id
       WHERE c.owner_id = ? AND COALESCE(cd.last_attempt_at, cd.created_at) >= ?`,
      [ownerId, since.toISOString()],
    ),
    all<{ day: string; attempts: number; successful: number }>(
      `SELECT substr(COALESCE(cd.last_attempt_at, cd.created_at), 1, 10) AS day,
        COUNT(*) AS attempts,
        COALESCE(SUM(CASE WHEN cd.status IN ('sent', 'delivered') THEN 1 ELSE 0 END), 0) AS successful
       FROM campaign_destinations cd JOIN campaigns c ON c.id = cd.campaign_id
       WHERE c.owner_id = ? AND COALESCE(cd.last_attempt_at, cd.created_at) >= ?
       GROUP BY day ORDER BY day ASC`,
      [ownerId, since.toISOString()],
    ),
    all<{ name: string; value: number }>(
      `SELECT a.category AS name, COUNT(*) AS value
       FROM campaign_destinations cd
       JOIN campaigns c ON c.id = cd.campaign_id
       JOIN advertisements a ON a.id = c.advertisement_id
       WHERE c.owner_id = ? AND cd.status IN ('sent', 'delivered')
         AND COALESCE(cd.last_attempt_at, cd.created_at) >= ?
       GROUP BY a.category ORDER BY value DESC`,
      [ownerId, since.toISOString()],
    ),
    all<{ id: string; title: string; successful: number; attempted: number }>(
      `SELECT a.id, a.title,
        COALESCE(SUM(CASE WHEN cd.status IN ('sent', 'delivered') THEN 1 ELSE 0 END), 0) AS successful,
        COUNT(cd.id) AS attempted
       FROM campaigns c
       JOIN advertisements a ON a.id = c.advertisement_id
       LEFT JOIN campaign_destinations cd ON cd.campaign_id = c.id
       WHERE c.owner_id = ? AND c.created_at >= ?
       GROUP BY a.id, a.title ORDER BY successful DESC LIMIT 5`,
      [ownerId, since.toISOString()],
    ),
  ]);

  const byDay = new Map(activityRows.map((row) => [row.day, row]));
  const activity = Array.from({ length: days }, (_, index) => {
    const date = new Date(since);
    date.setUTCDate(since.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    const row = byDay.get(key);
    return {
      day: date.toLocaleDateString('en-NG', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      attempts: Number(row?.attempts) || 0,
      successful: Number(row?.successful) || 0,
    };
  });

  return {
    days,
    totalAttempts: Number(totals?.attempts) || 0,
    successful: Number(totals?.successful) || 0,
    delivered: Number(totals?.delivered) || 0,
    failed: Number(totals?.failed) || 0,
    activity,
    byCategory: categories.map((row) => ({ name: row.name, value: Number(row.value) || 0 })),
    topAds: topRows.map((row) => ({
      id: row.id,
      title: row.title,
      successful: Number(row.successful) || 0,
      attempted: Number(row.attempted) || 0,
    })),
  };
}
