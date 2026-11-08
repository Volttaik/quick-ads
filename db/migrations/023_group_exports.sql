-- ============================================================================
-- 023: audience group export tracking
--
-- BulkSMS Nigeria's public API has no endpoint for contact groups, so groups
-- are created by importing a file in their dashboard. This records when each
-- group was last exported, so the owner can see what has changed since.
-- ============================================================================

ALTER TABLE sms_audience_groups ADD COLUMN last_exported_at TEXT;

CREATE INDEX IF NOT EXISTS sms_audience_groups_export_idx
  ON sms_audience_groups(last_exported_at);
