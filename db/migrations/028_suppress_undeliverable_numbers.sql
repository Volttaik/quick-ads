-- ============================================================================
-- 028: let the dispatcher suppress numbers the networks cannot deliver to
--
-- Nigerian carriers report undeliv/rejectd for numbers that are dead, invalid
-- or permanently blocked. Without a suppression, every later campaign buys the
-- same failure again. The reason list is widened here; the dispatcher inserts
-- a row only after the same number has failed twice, so one transient network
-- blip never removes a real contact.
--
-- sms_suppressions is rebuilt because SQLite cannot alter a CHECK constraint.
-- Every existing row is copied unchanged.
-- ============================================================================

DROP TABLE IF EXISTS sms_suppressions_new;
CREATE TABLE sms_suppressions_new (
  phone TEXT PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT 'stop'
    CHECK (reason IN ('stop', 'dnd', 'complaint', 'manual', 'undeliverable')),
  source TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO sms_suppressions_new (phone, reason, source, note, created_at, updated_at)
  SELECT phone, reason, source, note, created_at, updated_at FROM sms_suppressions;

DROP TABLE sms_suppressions;
ALTER TABLE sms_suppressions_new RENAME TO sms_suppressions;
