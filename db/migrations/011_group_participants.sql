-- Central participant directory for the WhatsApp distribution service.
--
-- Participants are discovered from groups the Quick Ads account has already
-- joined. A person is stored once, no matter how many groups they appear in.
-- Group membership does not create an opt-in record: participants can receive
-- private ads until they reply STOP. Consent state continues to live in
-- whatsapp_audience and the participant row mirrors it for the directory.
--
-- WhatsApp sometimes exposes an LID instead of a phone number. The private
-- routing identifier is preserved exactly as WhatsApp supplied it, and a phone
-- number is left NULL rather than invented.

ALTER TABLE whatsapp_broadcast_groups ADD COLUMN last_synced_at TEXT;
ALTER TABLE whatsapp_broadcast_groups ADD COLUMN participant_fingerprint TEXT NOT NULL DEFAULT '';
ALTER TABLE whatsapp_broadcast_groups ADD COLUMN sync_error TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS whatsapp_participants (
  -- Stable internal recipient id. Private WhatsApp identifiers never leave the
  -- service API.
  id TEXT PRIMARY KEY,
  -- Private routing identity: either <number>@s.whatsapp.net or <lid>@lid.
  whatsapp_id TEXT NOT NULL UNIQUE,
  identity_type TEXT NOT NULL DEFAULT 'phone'
    CHECK (identity_type IN ('phone', 'lid')),
  -- Digits only. NULL when WhatsApp only exposed an LID for this person.
  phone TEXT UNIQUE,
  lid TEXT UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'removed')),
  -- Mirrors whatsapp_audience. Group membership alone can never set this to
  -- 'subscribed'.
  consent_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (consent_status IN ('unknown', 'subscribed', 'unsubscribed')),
  consent_source TEXT NOT NULL DEFAULT '',
  audience_id TEXT,
  consent_at TEXT,
  unsubscribed_at TEXT,
  group_count INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  removed_at TEXT,
  -- Delivery history summary. Full per-message history remains in
  -- advertisement_distributions.
  last_advertisement_id TEXT,
  last_advertisement_at TEXT,
  advertisements_received INTEGER NOT NULL DEFAULT 0,
  welcome_intro_sent INTEGER NOT NULL DEFAULT 0 CHECK (welcome_intro_sent IN (0, 1)),
  intro_sent_at TEXT,
  intro_message_id TEXT,
  intro_delivered_at TEXT,
  intro_read_at TEXT,
  intro_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (intro_status IN ('pending', 'sending', 'sent', 'delivered', 'read', 'failed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS whatsapp_participants_status_idx
  ON whatsapp_participants(status, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_participants_consent_idx
  ON whatsapp_participants(consent_status, consent_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_participants_group_count_idx
  ON whatsapp_participants(group_count DESC, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_participants_first_seen_idx
  ON whatsapp_participants(first_seen_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_participants_name_idx
  ON whatsapp_participants(display_name);

-- One membership row per person per group. A person in five groups therefore
-- has one participant record and five membership rows.
CREATE TABLE IF NOT EXISTS whatsapp_group_participants (
  participant_id TEXT NOT NULL REFERENCES whatsapp_participants(id) ON DELETE CASCADE,
  whatsapp_group_id TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'left')),
  joined_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  left_at TEXT,
  PRIMARY KEY (participant_id, whatsapp_group_id)
);

CREATE INDEX IF NOT EXISTS whatsapp_group_participants_group_idx
  ON whatsapp_group_participants(whatsapp_group_id, status, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_group_participants_participant_idx
  ON whatsapp_group_participants(participant_id, status);

-- Introduction delivery state survives retries and Railway restarts.
ALTER TABLE whatsapp_contacts ADD COLUMN intro_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (intro_status IN ('pending', 'sending', 'sent', 'delivered', 'read', 'failed'));
ALTER TABLE whatsapp_contacts ADD COLUMN intro_delivered_at TEXT;
ALTER TABLE whatsapp_contacts ADD COLUMN intro_read_at TEXT;

UPDATE whatsapp_contacts
   SET intro_status = 'sent'
 WHERE intro_sent_at IS NOT NULL AND intro_status = 'pending';
