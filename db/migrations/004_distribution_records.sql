-- Simplified advertisement model additions and per-destination distribution
-- records. Legacy e-commerce/campaign columns are retained for historical
-- rows but are no longer written or exposed by the advertisement workflow.

ALTER TABLE advertisements ADD COLUMN instagram_url TEXT NOT NULL DEFAULT '';
ALTER TABLE advertisements ADD COLUMN facebook_url TEXT NOT NULL DEFAULT '';
ALTER TABLE advertisements ADD COLUMN other_social_url TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS advertisement_distributions (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES advertisement_submissions(id) ON DELETE CASCADE,
  advertisement_id TEXT NOT NULL REFERENCES advertisements(id) ON DELETE CASCADE,
  destination_type TEXT NOT NULL CHECK (destination_type IN ('recipient', 'group', 'status')),
  destination_address TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'delivered', 'read', 'failed', 'skipped')),
  message_id TEXT,
  error TEXT NOT NULL DEFAULT '',
  sent_at TEXT,
  delivered_at TEXT,
  read_at TEXT,
  viewed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS advertisement_distributions_submission_idx
  ON advertisement_distributions(submission_id, destination_type);
CREATE INDEX IF NOT EXISTS advertisement_distributions_advertisement_idx
  ON advertisement_distributions(advertisement_id, status);
CREATE INDEX IF NOT EXISTS advertisement_distributions_message_idx
  ON advertisement_distributions(message_id);
