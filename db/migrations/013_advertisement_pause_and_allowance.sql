-- Advertisement editing, pause/resume and the daily delivery allowance.
--
-- Pausing is an explicit, reversible state: an advertisement is paused while
-- paused_at is set, and every distribution claim ignores it. The advertisement
-- status, its order, payment record, purchased window and delivery history are
-- deliberately left untouched, so resuming simply clears the timestamp.
ALTER TABLE advertisements ADD COLUMN paused_at TEXT;

CREATE INDEX IF NOT EXISTS advertisements_paused_idx
  ON advertisements(paused_at) WHERE paused_at IS NOT NULL;

-- Minimum number of deliveries an advertisement may receive per UTC day.
-- Snapshotted on the order (rather than read from the package catalogue) so a
-- later catalogue change cannot alter an existing paid campaign. Existing
-- orders inherit the new ten-message allowance without any other change.
ALTER TABLE advertisement_orders ADD COLUMN daily_delivery_allowance INTEGER NOT NULL DEFAULT 10;
