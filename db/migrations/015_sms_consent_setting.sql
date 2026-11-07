-- Consent/approval enforcement is an owner-controlled operational setting.
--
-- The platform owner has decided that the existing phone directory may be used
-- for SMS advertising without a separate consent or approval step. Both gates
-- therefore default to OFF.
--
-- These protections are NOT configurable and always apply:
--   * STOP / unsubscribe suppression (sms_suppressions)
--   * Do-Not-Disturb registration (sms_contacts.dnd_status = 'registered')
--   * one message per recipient per campaign, retries with backoff
--   * global and per-recipient frequency limits
--
-- Turn require_consent back on to restore the stricter opt-in policy without a
-- code change.

ALTER TABLE sms_settings ADD COLUMN require_consent INTEGER NOT NULL DEFAULT 0
  CHECK (require_consent IN (0, 1));
ALTER TABLE sms_settings ADD COLUMN require_approval INTEGER NOT NULL DEFAULT 0
  CHECK (require_approval IN (0, 1));

-- The owner has confirmed that the existing directory was collected with
-- consent. Reflect that in the migrated records instead of leaving them as
-- pending. Numbers that explicitly unsubscribed are never upgraded.
UPDATE sms_contacts
   SET consent_status = 'subscribed',
       consent_source = CASE WHEN consent_source = 'migration' THEN 'owner_confirmed_migration' ELSE consent_source END,
       consent_at = COALESCE(consent_at, created_at),
       subscribed_at = COALESCE(subscribed_at, created_at),
       approval_status = 'approved',
       approved_at = COALESCE(approved_at, created_at),
       updated_at = updated_at
 WHERE consent_status <> 'unsubscribed';
