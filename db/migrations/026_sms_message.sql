-- ============================================================================
-- 026: dedicated SMS copy, separate from the public advertisement description
--
-- Advertisers now write two things:
--   * description — the long copy on their public advertisement page
--   * sms_message — the short text recipients actually receive
--
-- The SMS is capped at two pages when it is saved: the advertiser's copy plus
-- the sender name, the advertisement link and the opt-out instruction are
-- measured together with the same segment counter used for billing. An empty
-- sms_message keeps the built-in introduction, so existing advertisements and
-- campaigns are unaffected.
-- ============================================================================

ALTER TABLE advertisements ADD COLUMN sms_message TEXT NOT NULL DEFAULT '';
