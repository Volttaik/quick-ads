-- ============================================================================
-- 024: continuous batch delivery worker
--
-- Campaigns are no longer paced by a daily schedule. Each worker batch claims
-- up to 100 eligible recipients, records which batch every message belonged to,
-- and leaves the next batch due 60 seconds later. The submission row already
-- carries the queue window in `available_at`; this migration adds the batch
-- bookkeeping and the `unknown` state used when the provider outcome cannot be
-- proven (a timeout must never be retried blindly).
--
-- sms_messages is rebuilt because its status check constraint predates the
-- `unknown` state. No row, provider message id, cost or delivery timestamp is
-- changed; nothing is deleted.
-- ============================================================================

DROP TABLE IF EXISTS sms_messages_new;
CREATE TABLE sms_messages_new (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES advertisement_submissions(id) ON DELETE CASCADE,
  advertisement_id TEXT NOT NULL REFERENCES advertisements(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id TEXT,
  phone TEXT NOT NULL,
  customer_reference TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL DEFAULT 'bulksmsnigeria',
  provider_message_id TEXT,
  -- queued -> submitting -> submitted -> accepted -> delivered
  --                     \-> unknown (provider outcome not proven; never retried)
  --                                        \-> failed / rejected
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'submitting', 'submitted', 'accepted', 'delivered', 'unknown', 'failed', 'rejected', 'skipped', 'duplicate')),
  provider_status TEXT NOT NULL DEFAULT '',
  pages INTEGER NOT NULL DEFAULT 1 CHECK (pages > 0),
  cost_kobo INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'NGN',
  error TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TEXT,
  next_attempt_at TEXT,
  submitted_at TEXT,
  delivered_at TEXT,
  -- 1-based worker batch that carried this recipient; 0 means not batched yet.
  batch_number INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(submission_id, phone)
);

INSERT INTO sms_messages_new (
  id, submission_id, advertisement_id, owner_id, contact_id, phone,
  customer_reference, provider, provider_message_id, status, provider_status,
  pages, cost_kobo, currency, error, attempts, last_attempt_at,
  next_attempt_at, submitted_at, delivered_at, created_at, updated_at
)
SELECT
  id, submission_id, advertisement_id, owner_id, contact_id, phone,
  customer_reference, provider, provider_message_id, status, provider_status,
  pages, cost_kobo, currency, error, attempts, last_attempt_at,
  next_attempt_at, submitted_at, delivered_at, created_at, updated_at
FROM sms_messages;

DROP TABLE sms_messages;
ALTER TABLE sms_messages_new RENAME TO sms_messages;

CREATE INDEX IF NOT EXISTS sms_messages_campaign_idx
  ON sms_messages(submission_id, status);
CREATE INDEX IF NOT EXISTS sms_messages_advertisement_idx
  ON sms_messages(advertisement_id, status);
CREATE INDEX IF NOT EXISTS sms_messages_queue_idx
  ON sms_messages(status, next_attempt_at, created_at);
CREATE INDEX IF NOT EXISTS sms_messages_provider_idx
  ON sms_messages(provider_message_id);
CREATE INDEX IF NOT EXISTS sms_messages_phone_time_idx
  ON sms_messages(phone, submitted_at DESC);
CREATE INDEX IF NOT EXISTS sms_messages_delivery_idx
  ON sms_messages(status, submitted_at);
CREATE INDEX IF NOT EXISTS sms_messages_batch_idx
  ON sms_messages(submission_id, batch_number);

-- Batch bookkeeping on the campaign queue row. `available_at` is the next
-- batch window, `batch_number` counts claimed batches and `last_batch_at` is
-- the last time a batch was claimed for this campaign.
ALTER TABLE advertisement_submissions ADD COLUMN batch_number INTEGER NOT NULL DEFAULT 0;
ALTER TABLE advertisement_submissions ADD COLUMN last_batch_at TEXT;
