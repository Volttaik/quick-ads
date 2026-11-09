-- ============================================================================
-- 027: reopen campaigns stranded without a single message
--
-- A paid campaign could be finalized `failed` ("No eligible recipients are
-- available...") or left `processing` with an expired lease when a worker run
-- died before it queued anything. Both look identical in the dashboard — the
-- advertisement is paid for, nothing is sending, and no later worker run can
-- pick the campaign up, because only pending/processing rows are ever claimed.
--
-- This reopens exactly those rows: a successful, unexpired order, an
-- advertisement that is neither paused nor archived, and not one recipient
-- message submitted, in flight or of unknown outcome. Anything that already
-- reached a recipient is left untouched, so nothing is ever sent twice.
-- ============================================================================

UPDATE advertisement_submissions
   SET status = 'pending',
       attempts = 0,
       available_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
       lease_owner = NULL,
       lease_expires_at = NULL,
       completed_at = NULL,
       last_error = '',
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE status IN ('failed', 'processing')
   AND (lease_expires_at IS NULL
        OR lease_expires_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
   AND NOT EXISTS (
     SELECT 1 FROM sms_messages m
      WHERE m.submission_id = advertisement_submissions.id
        AND m.status IN ('submitting', 'submitted', 'accepted', 'delivered', 'unknown')
   )
   AND EXISTS (
     SELECT 1 FROM advertisement_orders o
      WHERE o.advertisement_id = advertisement_submissions.advertisement_id
        AND o.status = 'successful'
        AND (o.ends_at IS NULL OR o.ends_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
   )
   AND EXISTS (
     SELECT 1 FROM advertisements a
      WHERE a.id = advertisement_submissions.advertisement_id
        AND a.paused_at IS NULL
        AND a.archived_at IS NULL
   );

-- The re-opened campaigns must not still read as failed on the advertiser's
-- dashboard. Only orders whose queue row is pending with no message at all are
-- touched, so a completed or budget-limited campaign keeps its final status.
UPDATE advertisement_orders
   SET campaign_status = 'active',
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE campaign_status = 'failed'
   AND EXISTS (
     SELECT 1 FROM advertisement_submissions s
      WHERE s.advertisement_id = advertisement_orders.advertisement_id
        AND s.status = 'pending'
        AND NOT EXISTS (
          SELECT 1 FROM sms_messages m WHERE m.submission_id = s.id
        )
   );
