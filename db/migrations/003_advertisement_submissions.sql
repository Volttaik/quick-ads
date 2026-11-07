-- Quick Ads is a submission platform: the website writes advertisements here,
-- and the centrally operated WhatsApp service claims and distributes them.
-- One row per advertisement. Status is never set by the browser.

CREATE TABLE IF NOT EXISTS advertisement_submissions (
  id TEXT PRIMARY KEY,
  advertisement_id TEXT NOT NULL UNIQUE REFERENCES advertisements(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'published', 'failed', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  available_at TEXT,
  lease_owner TEXT,
  lease_expires_at TEXT,
  processing_started_at TEXT,
  completed_at TEXT,
  distribution_summary TEXT NOT NULL DEFAULT '{}',
  last_error TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS advertisement_submissions_queue_idx
  ON advertisement_submissions(status, available_at, submitted_at);
CREATE INDEX IF NOT EXISTS advertisement_submissions_owner_idx
  ON advertisement_submissions(owner_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS advertisement_submissions_lease_idx
  ON advertisement_submissions(lease_expires_at);
