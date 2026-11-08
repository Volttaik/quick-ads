-- ============================================================================
-- 020: first-time onboarding + the advertiser's complimentary preview message
--
-- Additive only. Nothing here touches campaigns, payments, deliveries or media.
-- ============================================================================

-- Onboarding is remembered per account, not per browser. Two timestamps keep
-- the distinction between "finished the tour" and "skipped it" auditable while
-- both mean "do not show it again automatically".
ALTER TABLE user_preferences ADD COLUMN onboarding_completed_at TEXT;
ALTER TABLE user_preferences ADD COLUMN onboarding_skipped_at TEXT;

-- Accounts that already existed are not new: mark them as having seen the
-- tour, so it only ever appears automatically for accounts created later.
UPDATE user_preferences
   SET onboarding_completed_at = COALESCE(
     (SELECT u.created_at FROM users u WHERE u.id = user_preferences.user_id),
     ''
   )
 WHERE onboarding_completed_at IS NULL;

-- One complimentary preview message per campaign, sent to the advertiser's own
-- number before the audience batch starts.
--
-- Kept out of sms_messages on purpose: recipient counts, reach, pages and the
-- campaign budget all read that table, and a preview must never consume part of
-- the purchased quantity or appear as an audience delivery.
--
--   status: pending -> sending -> sent
--                        \-----> failed  (after retries; campaign still runs)
--           skipped: the account had no deliverable number.
CREATE TABLE IF NOT EXISTS advertiser_preview_messages (
  id TEXT PRIMARY KEY,
  -- UNIQUE is what makes the preview once-per-campaign: every dispatcher run
  -- inserts with INSERT OR IGNORE, so a retry can never add a second row.
  submission_id TEXT NOT NULL UNIQUE,
  advertisement_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  provider TEXT NOT NULL DEFAULT 'bulksmsnigeria',
  provider_message_id TEXT,
  provider_status TEXT NOT NULL DEFAULT '',
  pages INTEGER NOT NULL DEFAULT 1,
  cost_kobo INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  next_attempt_at TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS advertiser_preview_advertisement_idx
  ON advertiser_preview_messages(advertisement_id, created_at);

CREATE INDEX IF NOT EXISTS advertiser_preview_status_idx
  ON advertiser_preview_messages(status, next_attempt_at);
