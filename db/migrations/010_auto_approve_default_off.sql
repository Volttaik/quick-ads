-- Auto Approve is opt-in. Switch the untouched seed row to OFF without
-- overwriting a choice the owner saved later (an owner save changes updated_at).
BEGIN;

UPDATE whatsapp_settings
   SET auto_approve = 0,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE id = 'default'
   AND auto_approve = 1
   AND updated_at = '1970-01-01T00:00:00.000Z';

-- SQLite cannot alter a column default in place. Rebuild the singleton table
-- so any future insert that omits auto_approve is also conservative; all
-- existing settings are copied unchanged.
DROP TABLE IF EXISTS whatsapp_settings_new;
CREATE TABLE whatsapp_settings_new (
  id TEXT PRIMARY KEY,
  auto_approve INTEGER NOT NULL DEFAULT 0 CHECK (auto_approve IN (0, 1)),
  daily_ad_limit INTEGER NOT NULL DEFAULT 1 CHECK (daily_ad_limit BETWEEN 0 AND 10),
  weekly_ad_limit INTEGER NOT NULL DEFAULT 3 CHECK (weekly_ad_limit BETWEEN 1 AND 20),
  batch_size INTEGER NOT NULL DEFAULT 20 CHECK (batch_size BETWEEN 1 AND 100),
  updated_at TEXT NOT NULL
);
INSERT INTO whatsapp_settings_new
  (id, auto_approve, daily_ad_limit, weekly_ad_limit, batch_size, updated_at)
SELECT id, auto_approve, daily_ad_limit, weekly_ad_limit, batch_size, updated_at
  FROM whatsapp_settings;
DROP TABLE whatsapp_settings;
ALTER TABLE whatsapp_settings_new RENAME TO whatsapp_settings;

COMMIT;
