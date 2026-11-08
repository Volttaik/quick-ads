-- ============================================================================
-- 017: one-time paid-campaign reset
--
-- All advertisements and payments that existed before this migration are
-- retired from the active platform. Nothing financial is deleted:
--   * every existing advertisement is archived and removed from dashboards,
--   * pending submissions are cancelled and queued messages are skipped,
--   * old orders/payments are stamped legacy_cleared_at for audit,
--   * each verified successful payment receives ONE complimentary placement
--     with the exact package, target reach and duration that was paid for.
--
-- Unpaid orders receive no credit. Rows are preserved rather than deleted so
-- payment verification, delivery history and campaign events remain auditable.
-- New campaigns created after this migration are untouched.
-- ============================================================================

ALTER TABLE advertisement_orders ADD COLUMN legacy_cleared_at TEXT;
ALTER TABLE advertisement_payments ADD COLUMN legacy_cleared_at TEXT;

-- One credit per verified paid order, including campaigns that had already
-- started delivering. The unique original_order_id makes this idempotent.
INSERT OR IGNORE INTO free_ad_standings
  (id, owner_id, original_order_id, original_advertisement_id, original_payment_id,
   package_code, package_name, package_price_kobo, target_reach, duration_days,
   status, reason, claimed_at, created_at, updated_at)
SELECT
  o.id,
  o.owner_id,
  o.id,
  o.advertisement_id,
  (SELECT p.id FROM advertisement_payments p
    WHERE p.order_id = o.id AND p.status = 'successful'
    ORDER BY p.verified_at ASC, p.created_at ASC LIMIT 1),
  o.package_code,
  CASE WHEN o.package_name <> '' THEN o.package_name ELSE o.package_code || ' Campaign' END,
  o.amount_kobo,
  MAX(1, o.target_reach),
  MAX(1, o.duration_days),
  'available',
  'Your previous paid campaign qualifies for a complimentary replacement at the same package level and recipient quantity.',
  strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM advertisement_orders o
WHERE o.status = 'successful'
  AND o.paid_at IS NOT NULL
  AND o.free_ad_standing_id IS NULL
  AND o.created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now')
  AND EXISTS (
    SELECT 1 FROM advertisement_payments p
     WHERE p.order_id = o.id AND p.status = 'successful'
  )
  AND NOT EXISTS (
    SELECT 1 FROM free_ad_standings f WHERE f.original_order_id = o.id
  );

-- Retire every advertisement that existed before the reset.
UPDATE advertisements
   SET status = 'archived',
       archived_at = COALESCE(archived_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
       paused_at = NULL,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now');

-- Stop any queued work for those advertisements.
UPDATE advertisement_submissions
   SET status = 'cancelled',
       lease_owner = NULL,
       lease_expires_at = NULL,
       completed_at = COALESCE(completed_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
       last_error = 'Retired during the paid-campaign reset. No further messages will be sent.',
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE status IN ('pending', 'processing')
   AND advertisement_id IN (
     SELECT id FROM advertisements
      WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now')
   );

UPDATE sms_messages
   SET status = 'skipped',
       error = 'Retired during the paid-campaign reset. This message was never sent.',
       next_attempt_at = NULL,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE status = 'queued'
   AND advertisement_id IN (
     SELECT id FROM advertisements
      WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now')
   );

-- Keep the financial rows, but exclude them from active workflows. Unpaid
-- checkouts are abandoned so they cannot be resumed against a retired ad.
UPDATE advertisement_orders
   SET status = CASE WHEN status = 'pending' THEN 'abandoned' ELSE status END,
       campaign_status = CASE
         WHEN status = 'pending' AND campaign_status IN ('scheduled', 'active') THEN 'cancelled'
         ELSE campaign_status
       END,
       legacy_cleared_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now');

UPDATE advertisement_payments
   SET status = CASE WHEN status = 'pending' THEN 'abandoned' ELSE status END,
       legacy_cleared_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now');
