-- Smart distribution, approvals and the conversational discovery experience.
--
-- Existing recipients and authorized groups are backfilled as approved so the
-- working audience is preserved. Only new requests are affected by the
-- Auto Approve setting.

ALTER TABLE whatsapp_audience ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'
  CHECK (approval_status IN ('pending', 'approved', 'rejected'));
ALTER TABLE whatsapp_audience ADD COLUMN approved_at TEXT;
UPDATE whatsapp_audience
   SET approved_at = COALESCE(subscribed_at, created_at)
 WHERE approval_status = 'approved' AND approved_at IS NULL;

ALTER TABLE whatsapp_broadcast_groups ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (approval_status IN ('pending', 'approved', 'rejected'));
UPDATE whatsapp_broadcast_groups
   SET approval_status = CASE WHEN authorized = 1 THEN 'approved' ELSE 'pending' END;

-- Singleton settings row. Defaults are deliberately conservative:
-- one promotional advertisement per day and no more than three per rolling
-- seven days. The console can change them, but not below safe bounds.
CREATE TABLE IF NOT EXISTS whatsapp_settings (
  id TEXT PRIMARY KEY,
  auto_approve INTEGER NOT NULL DEFAULT 1 CHECK (auto_approve IN (0, 1)),
  daily_ad_limit INTEGER NOT NULL DEFAULT 1 CHECK (daily_ad_limit BETWEEN 0 AND 10),
  weekly_ad_limit INTEGER NOT NULL DEFAULT 3 CHECK (weekly_ad_limit BETWEEN 1 AND 20),
  batch_size INTEGER NOT NULL DEFAULT 20 CHECK (batch_size BETWEEN 1 AND 100),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO whatsapp_settings
  (id, auto_approve, daily_ad_limit, weekly_ad_limit, batch_size, updated_at)
VALUES ('default', 1, 1, 3, 20, '1970-01-01T00:00:00.000Z');

-- Persistent conversation state and interests for each WhatsApp contact.
CREATE TABLE IF NOT EXISTS whatsapp_conversations (
  phone TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'idle'
    CHECK (state IN ('idle', 'menu', 'interests', 'search', 'discovering')),
  interests TEXT NOT NULL DEFAULT '[]',
  last_fallback_at TEXT,
  last_menu_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Advertisements already presented during discovery. Kept apart from campaign
-- delivery records so a requested discovery does not consume campaign
-- frequency and a campaign send does not hide everything from discovery.
CREATE TABLE IF NOT EXISTS whatsapp_discovery_sends (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  advertisement_id TEXT NOT NULL REFERENCES advertisements(id) ON DELETE CASCADE,
  sent_at TEXT NOT NULL,
  UNIQUE (phone, advertisement_id)
);

CREATE INDEX IF NOT EXISTS whatsapp_discovery_sends_phone_idx
  ON whatsapp_discovery_sends(phone, sent_at DESC);

-- Delivery history queries used by the frequency gate and discovery.
CREATE INDEX IF NOT EXISTS advertisement_distributions_recipient_time_idx
  ON advertisement_distributions(destination_type, destination_address, sent_at DESC);
