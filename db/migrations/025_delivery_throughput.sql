-- ============================================================================
-- 025: throughput ceilings for continuous batching
--
-- Campaigns now deliver 100 recipients per batch, one batch per minute. The old
-- platform guard (300 messages an hour, 1,000 a day) was sized for the retired
-- daily-slice schedule and would stall a paid campaign after its third batch.
-- These limits exist only to stop a runaway sending loop; BulkSMS Nigeria's
-- own rate limits are respected by the worker's pacing and backoff.
--
-- Existing settings are raised, never lowered, and no delivery or payment data
-- is touched.
-- ============================================================================

UPDATE sms_settings
   SET hourly_send_limit = CASE
         WHEN hourly_send_limit < 6000 THEN 6000
         ELSE hourly_send_limit
       END,
       daily_send_limit = CASE
         WHEN daily_send_limit < 100000 THEN 100000
         ELSE daily_send_limit
       END,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE id = 'default';
