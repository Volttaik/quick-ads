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
  onboarding_completed_at: string | null;
  onboarding_skipped_at: string | null;
  updated_at: string;
};

const DEFAULTS: UserPreferences = {
  viewMilestones: true,
  newReviews: true,
  lowBalance: true,
  weeklySummary: false,
  autoPause: true,
  onboardingCompleted: false,
};

/**
 * Onboarding counts as seen once the account has either finished the tour or
 * skipped it. Both are kept separately so support can tell them apart.
 */
function onboardingCompleted(row: PreferenceRow) {
  return Boolean(row.onboarding_completed_at || row.onboarding_skipped_at);
}

export async function getPreferences(userId: string): Promise<UserPreferences> {
  let row = await one<PreferenceRow>('SELECT * FROM user_preferences WHERE user_id = ?', [userId]);
  if (!row) {
    await run(
      `INSERT INTO user_preferences
       (user_id, view_milestones, new_reviews, low_balance, weekly_summary, auto_pause, updated_at)
       VALUES (?, 1, 1, 1, 0, 1, ?)`,
      [userId, isoNow()],
    );
    row = await one<PreferenceRow>('SELECT * FROM user_preferences WHERE user_id = ?', [userId]);
    return { ...DEFAULTS };
  }
  return {
    viewMilestones: Boolean(row.view_milestones),
    newReviews: Boolean(row.new_reviews),
    lowBalance: Boolean(row.low_balance),
    weeklySummary: Boolean(row.weekly_summary),
    autoPause: Boolean(row.auto_pause),
    onboardingCompleted: onboardingCompleted(row),
  };
}

export async function updatePreferences(userId: string, input: Partial<UserPreferences>) {
  const { onboardingCompleted: _ignored, ...flags } = input;
  const current = await getPreferences(userId);
  const next = { ...current, ...flags };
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

/**
 * Records that the guided tour was finished or skipped. The data is stored per
 * account, so a new device or a fresh browser does not bring the tour back.
 */
export async function markOnboardingSeen(userId: string, outcome: 'completed' | 'skipped') {
  await getPreferences(userId);
  const now = isoNow();
  await run(
    `UPDATE user_preferences
        SET onboarding_completed_at = CASE WHEN ? = 'completed' THEN COALESCE(onboarding_completed_at, ?) ELSE onboarding_completed_at END,
            onboarding_skipped_at = CASE WHEN ? = 'skipped' THEN COALESCE(onboarding_skipped_at, ?) ELSE onboarding_skipped_at END,
            updated_at = ?
      WHERE user_id = ?`,
    [outcome, now, outcome, now, now, userId],
  );
  return getPreferences(userId);
}
