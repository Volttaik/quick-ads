-- Platform-owned WhatsApp audience used by the independently deployed
-- Railway service. Advertisers never read these tables; the service manages
-- them through the HMAC-authenticated /api/internal/whatsapp endpoints.
--
-- Group rows are discovered from groups the Quick Ads account has already
-- joined. Membership is not consent, so recipients are only stored after an
-- explicit opt-in (inbound message or opt-in link) and group distribution
-- requires the owner to authorize the group.

CREATE TABLE IF NOT EXISTS whatsapp_audience (
  id TEXT PRIMARY KEY,
  -- International number, digits only (no + or spaces).
  phone TEXT NOT NULL UNIQUE,
  whatsapp_id TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT '',
  consent_source TEXT NOT NULL DEFAULT 'inbound_message',
  consent_status TEXT NOT NULL DEFAULT 'subscribed'
    CHECK (consent_status IN ('pending', 'subscribed', 'unsubscribed')),
  subscribed_at TEXT,
  unsubscribed_at TEXT,
  last_interaction_at TEXT,
  last_advertisement_id TEXT,
  welcome_sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS whatsapp_audience_status_idx
  ON whatsapp_audience(consent_status, subscribed_at DESC);

CREATE TABLE IF NOT EXISTS whatsapp_broadcast_groups (
  id TEXT PRIMARY KEY,
  whatsapp_group_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  member_count INTEGER,
  -- A group is usable for promotions only when the owner authorized it and
  -- the group rules allow promotional posts.
  status TEXT NOT NULL DEFAULT 'joined'
    CHECK (status IN ('joined', 'left', 'restricted', 'invalid')),
  authorized INTEGER NOT NULL DEFAULT 0 CHECK (authorized IN (0, 1)),
  allows_promotions INTEGER NOT NULL DEFAULT 0 CHECK (allows_promotions IN (0, 1)),
  last_seen_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS whatsapp_broadcast_groups_authorized_idx
  ON whatsapp_broadcast_groups(authorized, allows_promotions);
