-- Scheduled campaign distribution, per-recipient profile metadata, click
-- tracking and an auditable campaign event timeline.
--
-- Campaigns are distributed gradually over the period purchased with the
-- package. Orders therefore carry their own start/end window and a campaign
-- lifecycle that is separate from the payment status. Existing paid orders
-- are backfilled from their payment date using the package duration.
--
-- The recipient JID remains the internal delivery address in
-- advertisement_distributions. whatsapp_audience gains cached public profile
-- metadata so the customer dashboard can show a familiar WhatsApp row without
-- ever exposing the JID.

ALTER TABLE advertisement_orders ADD COLUMN duration_days INTEGER NOT NULL DEFAULT 30;
ALTER TABLE advertisement_orders ADD COLUMN starts_at TEXT;
ALTER TABLE advertisement_orders ADD COLUMN ends_at TEXT;
ALTER TABLE advertisement_orders ADD COLUMN campaign_status TEXT NOT NULL DEFAULT 'scheduled';

UPDATE advertisement_orders
   SET duration_days = CASE package_code
         WHEN 'small' THEN 7
         WHEN 'medium' THEN 14
         ELSE 30
       END;

UPDATE advertisement_orders
   SET starts_at = COALESCE(paid_at, verified_at, created_at),
       ends_at = strftime(
         '%Y-%m-%dT%H:%M:%fZ',
         COALESCE(paid_at, verified_at, created_at),
         '+' || duration_days || ' days'
       ),
       campaign_status = CASE WHEN status = 'successful' THEN 'active' ELSE 'scheduled' END;

CREATE INDEX IF NOT EXISTS advertisement_orders_campaign_idx
  ON advertisement_orders(campaign_status, ends_at);

-- Cached WhatsApp profile metadata. A profile is refreshed at most once per
-- cache window; the JID stays in advertisement_distributions for routing.
ALTER TABLE whatsapp_audience ADD COLUMN profile_picture_url TEXT NOT NULL DEFAULT '';
ALTER TABLE whatsapp_audience ADD COLUMN profile_synced_at TEXT;

-- Durable campaign timeline. event_key makes recording idempotent, so a
-- repeated callback or a bot restart cannot duplicate activation/batch events.
CREATE TABLE IF NOT EXISTS campaign_events (
  id TEXT PRIMARY KEY,
  advertisement_id TEXT NOT NULL REFERENCES advertisements(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'system'
    CHECK (channel IN ('system', 'recipient', 'group', 'status')),
  batch_id TEXT,
  message_id TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  event_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS campaign_events_advertisement_idx
  ON campaign_events(advertisement_id, created_at DESC);

-- One genuine click per visitor per campaign per UTC day. The visitor hash is
-- derived from the request with a daily salt; raw IP addresses are not stored.
CREATE TABLE IF NOT EXISTS advertisement_clicks (
  id TEXT PRIMARY KEY,
  advertisement_id TEXT NOT NULL REFERENCES advertisements(id) ON DELETE CASCADE,
  tracking_id TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  clicked_on TEXT NOT NULL,
  destination TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (advertisement_id, visitor_hash, clicked_on)
);

CREATE INDEX IF NOT EXISTS advertisement_clicks_advertisement_idx
  ON advertisement_clicks(advertisement_id, clicked_on);

-- Daily analytics group delivery timestamps, so this index keeps the report
-- query independent of the large recipient-list query.
CREATE INDEX IF NOT EXISTS advertisement_distributions_ad_sent_idx
  ON advertisement_distributions(advertisement_id, sent_at);

-- Profile refresh lookups by the bot.
CREATE INDEX IF NOT EXISTS whatsapp_audience_profile_idx
  ON whatsapp_audience(profile_synced_at);
