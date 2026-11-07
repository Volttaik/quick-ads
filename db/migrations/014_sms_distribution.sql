-- ============================================================================
-- WhatsApp -> SMS migration
--
-- This is an in-place migration. It does NOT create a second database.
--   1. Existing phone numbers and consent/approval state are copied from the
--      WhatsApp directory into sms_contacts (no number is deleted).
--   2. Explicit STOP requests become durable sms_suppressions, so they survive
--      even if the contact record is later removed.
--   3. Historic per-destination delivery rows are copied into sms_messages so
--      campaign history remains reportable after WhatsApp is gone.
--   4. The inactive WhatsApp tables are dropped only after both copies.
--   5. Paid orders get an SMS pricing snapshot; existing prices are unchanged.
-- ============================================================================

-- ---------------------------------------------------------------- contacts --
CREATE TABLE IF NOT EXISTS sms_contacts (
  id TEXT PRIMARY KEY,
  -- International format, digits only (234XXXXXXXXXX), no + or spaces.
  phone TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  -- Possession of a number is not consent. Only subscribed + approved rows
  -- are eligible for promotional SMS.
  consent_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (consent_status IN ('pending', 'subscribed', 'unsubscribed')),
  consent_source TEXT NOT NULL DEFAULT 'migration',
  consent_at TEXT,
  subscribed_at TEXT,
  unsubscribed_at TEXT,
  approval_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_at TEXT,
  -- Do-Not-Disturb status. 'unknown' is never treated as clear.
  dnd_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (dnd_status IN ('unknown', 'clear', 'registered')),
  dnd_checked_at TEXT,
  last_interaction_at TEXT,
  last_advertisement_id TEXT,
  last_advertisement_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS sms_contacts_consent_idx
  ON sms_contacts(consent_status, approval_status, dnd_status);
CREATE INDEX IF NOT EXISTS sms_contacts_created_idx
  ON sms_contacts(created_at DESC);
CREATE INDEX IF NOT EXISTS sms_contacts_last_ad_idx
  ON sms_contacts(last_advertisement_at DESC);

-- Existing audience numbers (digits only in the old schema). The old
-- normalization stripped +/00, so the only repair needed is a leading 0 or a
-- bare 10-digit national number.
INSERT OR IGNORE INTO sms_contacts
  (id, phone, display_name, consent_status, consent_source, consent_at,
   subscribed_at, unsubscribed_at, approval_status, approved_at,
   last_interaction_at, last_advertisement_id, last_advertisement_at,
   created_at, updated_at)
SELECT
  id,
  CASE
    WHEN phone LIKE '0%' THEN '234' || substr(phone, 2)
    WHEN length(phone) = 10 THEN '234' || phone
    ELSE phone
  END,
  display_name,
  consent_status,
  consent_source,
  COALESCE(consent_at, subscribed_at, created_at),
  subscribed_at,
  unsubscribed_at,
  approval_status,
  COALESCE(approved_at, CASE WHEN approval_status = 'approved' THEN COALESCE(subscribed_at, created_at) END),
  last_interaction_at,
  last_advertisement_id,
  last_advertisement_at,
  created_at,
  updated_at
FROM whatsapp_audience
WHERE phone IS NOT NULL AND phone <> '';

-- Group participants who never explicitly opted in are preserved as pending
-- contacts. They are visible to the owner but remain ineligible until consent
-- is recorded and the request is approved.
INSERT OR IGNORE INTO sms_contacts
  (id, phone, display_name, consent_status, consent_source, consent_at,
   subscribed_at, unsubscribed_at, approval_status, approved_at,
   last_interaction_at, last_advertisement_id, last_advertisement_at,
   created_at, updated_at)
SELECT
  id,
  CASE
    WHEN phone LIKE '0%' THEN '234' || substr(phone, 2)
    WHEN length(phone) = 10 THEN '234' || phone
    ELSE phone
  END,
  display_name,
  CASE consent_status
    WHEN 'unsubscribed' THEN 'unsubscribed'
    WHEN 'subscribed' THEN 'subscribed'
    ELSE 'pending'
  END,
  'whatsapp_group_directory',
  consent_at,
  COALESCE(consent_at, created_at),
  unsubscribed_at,
  'pending',
  NULL,
  last_seen_at,
  last_advertisement_id,
  last_advertisement_at,
  first_seen_at,
  updated_at
FROM whatsapp_participants
WHERE phone IS NOT NULL AND phone <> '';

-- ------------------------------------------------------------ suppressions --
CREATE TABLE IF NOT EXISTS sms_suppressions (
  phone TEXT PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT 'stop'
    CHECK (reason IN ('stop', 'dnd', 'complaint', 'manual')),
  source TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO sms_suppressions (phone, reason, source, note, created_at, updated_at)
SELECT
  CASE
    WHEN phone LIKE '0%' THEN '234' || substr(phone, 2)
    WHEN length(phone) = 10 THEN '234' || phone
    ELSE phone
  END,
  'stop', 'migration', 'Unsubscribed before the SMS migration.', COALESCE(unsubscribed_at, updated_at), updated_at
FROM whatsapp_audience
WHERE consent_status = 'unsubscribed' AND phone IS NOT NULL AND phone <> '';

-- A STOP always outranks an earlier subscription. Without this, a number with
-- both a historic opt-in and a later opt-out would appear subscribed after the
-- rows are merged by normalized phone.
UPDATE sms_contacts
   SET consent_status = 'unsubscribed',
       unsubscribed_at = COALESCE(unsubscribed_at, updated_at),
       updated_at = updated_at
 WHERE phone IN (SELECT phone FROM sms_suppressions);

-- --------------------------------------------------------------- settings --
-- Platform-wide SMS controls. Sender ID and API credentials live in server
-- environment variables; only non-secret operational settings are stored here.
CREATE TABLE IF NOT EXISTS sms_settings (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL DEFAULT '',
  -- Snapshot of the provider cost used for margin reporting (kobo per page).
  cost_per_page_kobo INTEGER NOT NULL DEFAULT 649 CHECK (cost_per_page_kobo > 0),
  daily_send_limit INTEGER NOT NULL DEFAULT 1000 CHECK (daily_send_limit BETWEEN 1 AND 100000),
  hourly_send_limit INTEGER NOT NULL DEFAULT 300 CHECK (hourly_send_limit BETWEEN 1 AND 20000),
  batch_size INTEGER NOT NULL DEFAULT 25 CHECK (batch_size BETWEEN 1 AND 200),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  min_spacing_hours INTEGER NOT NULL DEFAULT 48 CHECK (min_spacing_hours BETWEEN 1 AND 720),
  daily_ad_limit INTEGER NOT NULL DEFAULT 1 CHECK (daily_ad_limit BETWEEN 0 AND 10),
  weekly_ad_limit INTEGER NOT NULL DEFAULT 3 CHECK (weekly_ad_limit BETWEEN 1 AND 20),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO sms_settings
  (id, sender_id, cost_per_page_kobo, daily_send_limit, hourly_send_limit,
   batch_size, max_attempts, min_spacing_hours, daily_ad_limit, weekly_ad_limit, updated_at)
VALUES ('default', '', 649, 1000, 300, 25, 3, 48, 1, 3, '1970-01-01T00:00:00.000Z');

-- ---------------------------------------------------------- message ledger --
-- One row per recipient per campaign. UNIQUE(submission_id, phone) is the
-- duplicate-send guard; customer_reference is the idempotency key sent to the
-- provider and used to reconcile delivery webhooks.
CREATE TABLE IF NOT EXISTS sms_messages (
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
  --                                        \-> failed / rejected
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'submitting', 'submitted', 'accepted', 'delivered', 'failed', 'rejected', 'skipped', 'duplicate')),
  -- Raw provider delivery status (for example delivrd, undeliv, expired).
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
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(submission_id, phone)
);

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

-- Webhook idempotency. Provider retries can deliver the same update twice.
CREATE TABLE IF NOT EXISTS sms_delivery_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'bulksmsnigeria',
  provider_message_id TEXT NOT NULL,
  recipient TEXT NOT NULL,
  provider_status TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('delivered', 'failed')),
  payload TEXT NOT NULL DEFAULT '{}',
  received_at TEXT NOT NULL,
  UNIQUE (provider, provider_message_id, recipient, provider_status)
);

CREATE INDEX IF NOT EXISTS sms_delivery_events_message_idx
  ON sms_delivery_events(provider_message_id, received_at DESC);

-- Copy historic per-recipient delivery rows. Status vocabulary maps onto the
-- SMS lifecycle; a legacy "sent" was never a confirmed delivery, so it becomes
-- "submitted" rather than "delivered". The strongest row wins when a legacy
-- campaign had multiple attempts for the same address.
INSERT OR IGNORE INTO sms_messages
  (id, submission_id, advertisement_id, owner_id, contact_id, phone,
   customer_reference, provider, provider_message_id, status, provider_status,
   pages, cost_kobo, currency, error, attempts, last_attempt_at,
   submitted_at, delivered_at, created_at, updated_at)
SELECT
  d.id,
  d.submission_id,
  d.advertisement_id,
  s.owner_id,
  d.recipient_id,
  d.destination_address,
  'legacy:' || d.id,
  'legacy',
  d.message_id,
  CASE d.status
    WHEN 'sent' THEN 'submitted'
    WHEN 'delivered' THEN 'delivered'
    WHEN 'read' THEN 'delivered'
    WHEN 'failed' THEN 'failed'
    ELSE 'skipped'
  END,
  d.status,
  1,
  0,
  'NGN',
  d.error,
  1,
  d.sent_at,
  d.sent_at,
  d.delivered_at,
  d.created_at,
  d.updated_at
FROM advertisement_distributions d
JOIN advertisement_submissions s ON s.id = d.submission_id
WHERE d.destination_type = 'recipient' AND d.destination_address <> ''
ORDER BY CASE d.status
  WHEN 'read' THEN 4
  WHEN 'delivered' THEN 3
  WHEN 'sent' THEN 2
  WHEN 'failed' THEN 1
  ELSE 0
END DESC;

-- ------------------------------------------------------- order pricing snapshot --
-- Existing package prices are untouched. These columns only record the SMS
-- cost estimate used for margin reporting and the campaign budget guard.
ALTER TABLE advertisement_orders ADD COLUMN price_per_page_kobo INTEGER NOT NULL DEFAULT 649;
ALTER TABLE advertisement_orders ADD COLUMN estimated_pages INTEGER NOT NULL DEFAULT 1;
ALTER TABLE advertisement_orders ADD COLUMN estimated_cost_kobo INTEGER NOT NULL DEFAULT 0;

UPDATE advertisement_orders
   SET estimated_cost_kobo = target_reach * price_per_page_kobo * estimated_pages
 WHERE estimated_cost_kobo = 0;

ALTER TABLE advertisement_submissions ADD COLUMN audience_segment TEXT NOT NULL DEFAULT 'all';

CREATE INDEX IF NOT EXISTS advertisement_orders_sms_campaign_idx
  ON advertisement_orders(campaign_status, ends_at);

-- --------------------------------------------------------- remove WhatsApp --
-- Everything below is inactive after the copies above. The phone numbers now
-- live in sms_contacts; delivery history lives in sms_messages.
DROP TABLE IF EXISTS whatsapp_group_participants;
DROP TABLE IF EXISTS whatsapp_participants;
DROP TABLE IF EXISTS whatsapp_conversations;
DROP TABLE IF EXISTS whatsapp_discovery_sends;
DROP TABLE IF EXISTS whatsapp_broadcast_groups;
DROP TABLE IF EXISTS whatsapp_contacts;
DROP TABLE IF EXISTS whatsapp_audience;
DROP TABLE IF EXISTS whatsapp_settings;
DROP TABLE IF EXISTS whatsapp_import_jobs;
DROP TABLE IF EXISTS whatsapp_groups;
DROP TABLE IF EXISTS whatsapp_connections;
