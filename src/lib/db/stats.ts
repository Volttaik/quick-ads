import 'server-only';

import { all, one } from '@/lib/db/client';
import { listCampaigns } from '@/lib/db/campaigns';
import { getConnectionStatus } from '@/lib/ad-service/client';
import type { DashboardStats } from '@/lib/types';

export async function getDashboardStats(ownerId: string): Promise<DashboardStats> {
  const [ads, campaigns, attempts, connection] = await Promise.all([
    one<{ total: number; published: number }>(
      `SELECT COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS published
       FROM advertisements WHERE owner_id = ? AND status != 'archived'`,
      [ownerId],
    ),
    one<{ active: number; completed: number }>(
      `SELECT
        COALESCE(SUM(CASE WHEN status IN ('queued', 'running', 'paused') THEN 1 ELSE 0 END), 0) AS active,
        COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed
       FROM campaigns WHERE owner_id = ?`,
      [ownerId],
    ),
    one<{ attempts: number; successful: number; failed: number }>(
      `SELECT
        COALESCE(SUM(cd.attempts), 0) AS attempts,
        COALESCE(SUM(CASE WHEN cd.status IN ('sent', 'delivered') THEN 1 ELSE 0 END), 0) AS successful,
        COALESCE(SUM(CASE WHEN cd.status = 'failed' THEN 1 ELSE 0 END), 0) AS failed
       FROM campaign_destinations cd JOIN campaigns c ON c.id = cd.campaign_id
       WHERE c.owner_id = ?`,
      [ownerId],
    ),
    getConnectionStatus(),
  ]);

  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - 6);
  const activityRows = await all<{ day: string; attempts: number; successful: number }>(
    `SELECT substr(COALESCE(cd.last_attempt_at, cd.created_at), 1, 10) AS day,
      COUNT(*) AS attempts,
      COALESCE(SUM(CASE WHEN cd.status IN ('sent', 'delivered') THEN 1 ELSE 0 END), 0) AS successful
     FROM campaign_destinations cd JOIN campaigns c ON c.id = cd.campaign_id
     WHERE c.owner_id = ? AND COALESCE(cd.last_attempt_at, cd.created_at) >= ?
     GROUP BY day ORDER BY day ASC`,
    [ownerId, since.toISOString()],
  );
  const byDay = new Map(activityRows.map((row) => [row.day, row]));
  const activity = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(since);
    date.setUTCDate(since.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    const row = byDay.get(key);
    return {
      day: date.toLocaleDateString('en-NG', { weekday: 'short', timeZone: 'UTC' }),
      attempts: Number(row?.attempts) || 0,
      successful: Number(row?.successful) || 0,
    };
  });
  const recentCampaigns = await listCampaigns(ownerId, 5);

  return {
    totalAds: Number(ads?.total) || 0,
    publishedAds: Number(ads?.published) || 0,
    activeCampaigns: Number(campaigns?.active) || 0,
    completedCampaigns: Number(campaigns?.completed) || 0,
    totalAttempts: Number(attempts?.attempts) || 0,
    successfulSends: Number(attempts?.successful) || 0,
    failedSends: Number(attempts?.failed) || 0,
    activity,
    recentCampaigns,
    connection,
  };
}
