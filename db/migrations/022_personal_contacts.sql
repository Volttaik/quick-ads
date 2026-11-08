-- ============================================================================
-- 022: advertiser personal contacts and campaign recipient plans
--
-- Two separate ideas:
--   1. advertiser_contacts — numbers an advertiser imported from their own
--      device. Private to that owner, never part of the shared directory.
--   2. campaign_recipients — the final recipient selection for a campaign,
--      stored before delivery so the same person can never be picked twice and
--      the purchased quantity is a hard ceiling.
-- ============================================================================

CREATE TABLE IF NOT EXISTS advertiser_contacts (
  id TEXT PRIMARY KEY,
  -- The authenticated advertiser who imported the number.
  owner_id TEXT NOT NULL,
  -- International format, digits only, matching sms_contacts.phone.
  phone TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  -- device | csv | vcf | manual — how the number arrived.
  import_source TEXT NOT NULL DEFAULT 'device',
  -- The advertiser confirmed they have permission to send promotional messages
  -- to this number. Device import alone is never treated as consent.
  consent_confirmed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- One row per number per advertiser: importing the same contacts twice never
-- creates duplicates, and two advertisers may hold the same number privately.
CREATE UNIQUE INDEX IF NOT EXISTS advertiser_contacts_owner_phone_idx
  ON advertiser_contacts(owner_id, phone);

CREATE INDEX IF NOT EXISTS advertiser_contacts_owner_created_idx
  ON advertiser_contacts(owner_id, created_at);

CREATE TABLE IF NOT EXISTS campaign_recipients (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  advertisement_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  -- personal: the advertiser's own imported contact, prioritised.
  -- network: filled from the shared Quick Ads audience.
  source TEXT NOT NULL CHECK (source IN ('personal', 'network')),
  -- advertiser_contacts.id for personal rows, sms_contacts.id for network rows.
  contact_id TEXT,
  -- Order inside the plan, so selection is predictable and repeatable.
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- A phone number can appear at most once in a campaign, whatever its source.
CREATE UNIQUE INDEX IF NOT EXISTS campaign_recipients_submission_phone_idx
  ON campaign_recipients(submission_id, phone);

CREATE INDEX IF NOT EXISTS campaign_recipients_submission_idx
  ON campaign_recipients(submission_id, source, position);
