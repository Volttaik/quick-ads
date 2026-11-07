-- Recipient intelligence, richer conversation memory and group publication
-- history. Existing consent, delivery and campaign records are preserved.
--
-- Internal recipient IDs remain the stable identity. The WhatsApp JID/phone
-- stays private for routing, while customer-facing reports use display names
-- and cached profile pictures.

ALTER TABLE whatsapp_audience ADD COLUMN first_interacted_at TEXT;
ALTER TABLE whatsapp_audience ADD COLUMN consent_at TEXT;
ALTER TABLE whatsapp_audience ADD COLUMN subscription_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE whatsapp_audience ADD COLUMN last_advertisement_at TEXT;

UPDATE whatsapp_audience
   SET first_interacted_at = COALESCE(first_interacted_at, subscribed_at, last_interaction_at, created_at),
       consent_at = COALESCE(consent_at, subscribed_at, created_at),
       subscription_status = CASE consent_status
         WHEN 'subscribed' THEN 'active'
         WHEN 'unsubscribed' THEN 'stopped'
         ELSE 'pending'
       END;

CREATE INDEX IF NOT EXISTS whatsapp_audience_interaction_idx
  ON whatsapp_audience(last_interaction_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_audience_first_interaction_idx
  ON whatsapp_audience(first_interacted_at DESC);

-- Structured, limited conversation memory. `presented_ads` only retains the
-- small set needed for "more like this" and the contact-advertiser option.
ALTER TABLE whatsapp_conversations ADD COLUMN recipient_id TEXT;
ALTER TABLE whatsapp_conversations ADD COLUMN last_intent TEXT NOT NULL DEFAULT '';
ALTER TABLE whatsapp_conversations ADD COLUMN last_search TEXT NOT NULL DEFAULT '';
ALTER TABLE whatsapp_conversations ADD COLUMN last_categories TEXT NOT NULL DEFAULT '[]';
ALTER TABLE whatsapp_conversations ADD COLUMN presented_ads TEXT NOT NULL DEFAULT '[]';
ALTER TABLE whatsapp_conversations ADD COLUMN about_sent_at TEXT;
ALTER TABLE whatsapp_conversations ADD COLUMN advertise_sent_at TEXT;
ALTER TABLE whatsapp_conversations ADD COLUMN last_greeting_at TEXT;

UPDATE whatsapp_conversations
   SET recipient_id = (
     SELECT id FROM whatsapp_audience
      WHERE whatsapp_audience.phone = whatsapp_conversations.phone
   )
 WHERE recipient_id IS NULL;

CREATE INDEX IF NOT EXISTS whatsapp_conversations_recipient_idx
  ON whatsapp_conversations(recipient_id);
CREATE INDEX IF NOT EXISTS whatsapp_conversations_activity_idx
  ON whatsapp_conversations(updated_at DESC);

-- Group metadata is kept separately from individual-recipient consent. Group
-- membership is never treated as permission to send private advertisements.
ALTER TABLE whatsapp_broadcast_groups ADD COLUMN joined_at TEXT;
ALTER TABLE whatsapp_broadcast_groups ADD COLUMN metadata TEXT NOT NULL DEFAULT '{}';
ALTER TABLE whatsapp_broadcast_groups ADD COLUMN last_posted_at TEXT;

UPDATE whatsapp_broadcast_groups
   SET joined_at = COALESCE(joined_at, created_at)
 WHERE joined_at IS NULL;

CREATE INDEX IF NOT EXISTS whatsapp_broadcast_groups_posted_idx
  ON whatsapp_broadcast_groups(last_posted_at DESC);

-- Attribute deliveries to the stable recipient ID as well as the private
-- routing address. Existing rows are backfilled by phone.
ALTER TABLE advertisement_distributions ADD COLUMN recipient_id TEXT;

UPDATE advertisement_distributions
   SET recipient_id = (
     SELECT id FROM whatsapp_audience
      WHERE whatsapp_audience.phone = advertisement_distributions.destination_address
   )
 WHERE recipient_id IS NULL AND destination_type = 'recipient';

CREATE INDEX IF NOT EXISTS advertisement_distributions_recipient_id_idx
  ON advertisement_distributions(advertisement_id, recipient_id);

ALTER TABLE whatsapp_discovery_sends ADD COLUMN recipient_id TEXT;

UPDATE whatsapp_discovery_sends
   SET recipient_id = (
     SELECT id FROM whatsapp_audience
      WHERE whatsapp_audience.phone = whatsapp_discovery_sends.phone
   )
 WHERE recipient_id IS NULL;

CREATE INDEX IF NOT EXISTS whatsapp_discovery_sends_recipient_idx
  ON whatsapp_discovery_sends(recipient_id, sent_at DESC);

ALTER TABLE advertisement_clicks ADD COLUMN recipient_id TEXT;

CREATE INDEX IF NOT EXISTS advertisement_clicks_recipient_idx
  ON advertisement_clicks(advertisement_id, recipient_id);
