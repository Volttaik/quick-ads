import 'server-only';

import { isoNow, one, run } from '@/lib/db/client';
import type { UserPreferences } from '@/lib/types';

type PreferenceRow = {
  user_id: string;
  view_milestones: number;
  new_reviews: number;
  low_balance: number;
  weekly_summary: number;
  auto_pause: number;
  updated_at: string;
};

export async function getPreferences(userId: string): Promise<UserPreferences> {
  const row = await one<PreferenceRow>('SELECT * FROM user_preferences WHERE user_id = ?', [userId]);
  if (!row) {
    await run(
      `INSERT INTO user_preferences
       (user_id, view_milestones, new_reviews, low_balance, weekly_summary, auto_pause, updated_at)
       VALUES (?, 1, 1, 1, 0, 1, ?)`,
      [userId, isoNow()],
    );
    return { viewMilestones: true, newReviews: true, lowBalance: true, weeklySummary: false, autoPause: true };
  }
  return {
    viewMilestones: Boolean(row.view_milestones),
    newReviews: Boolean(row.new_reviews),
    lowBalance: Boolean(row.low_balance),
    weeklySummary: Boolean(row.weekly_summary),
    autoPause: Boolean(row.auto_pause),
  };
}

export async function updatePreferences(userId: string, input: Partial<UserPreferences>) {
  const current = await getPreferences(userId);
  const next = { ...current, ...input };
  await run(
    `UPDATE user_preferences SET view_milestones = ?, new_reviews = ?, low_balance = ?,
     weekly_summary = ?, auto_pause = ?, updated_at = ? WHERE user_id = ?`,
    [
      next.viewMilestones ? 1 : 0,
      next.newReviews ? 1 : 0,
      next.lowBalance ? 1 : 0,
      next.weeklySummary ? 1 : 0,
      next.autoPause ? 1 : 0,
      isoNow(),
      userId,
    ],
  );
  return next;
}
