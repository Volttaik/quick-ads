-- Extends the existing consent tables rather than duplicating them. The
-- recipients, recipient_consents, whatsapp_groups, campaigns and
-- distribution_logs tables remain the source of truth for the directory.

ALTER TABLE recipients ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE recipients ADD COLUMN subscribed_at TEXT;

CREATE INDEX IF NOT EXISTS recipients_owner_created_idx ON recipients(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS recipients_owner_phone_idx ON recipients(owner_id, phone);
CREATE INDEX IF NOT EXISTS whatsapp_groups_owner_status_idx ON whatsapp_groups(owner_id, status);

CREATE TABLE IF NOT EXISTS whatsapp_import_jobs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'import',
  total_rows INTEGER NOT NULL DEFAULT 0,
  imported_rows INTEGER NOT NULL DEFAULT 0,
  duplicate_rows INTEGER NOT NULL DEFAULT 0,
  invalid_rows INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed'
    CHECK (status IN ('processing', 'completed', 'failed')),
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS whatsapp_import_jobs_owner_idx ON whatsapp_import_jobs(owner_id, created_at DESC);
