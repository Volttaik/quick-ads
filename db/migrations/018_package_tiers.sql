-- ============================================================================
-- 018: tiered advertising packages
--
-- The catalogue moved from three packages (small/medium/mega) to scalable
-- tiers (starter … enterprise). The order and compensation tables constrained
-- package_code to the retired three values, so those constraints have to be
-- removed before a new package can be recorded.
--
-- Nothing financial changes here: every order, payment, campaign window and
-- compensation credit is copied across unchanged. package_code is validated in
-- the application against the catalogue (src/lib/packages.ts), so adding a
-- larger package later needs no schema change.
-- ============================================================================

-- Staging copies are left free of foreign keys so the parent table can be
-- rebuilt without an implicit cascading delete of payment rows.
DROP TABLE IF EXISTS advertisement_payments_backup;
CREATE TABLE advertisement_payments_backup AS SELECT * FROM advertisement_payments;

DROP TABLE IF EXISTS advertisement_orders_new;
CREATE TABLE advertisement_orders_new (
  id TEXT PRIMARY KEY,
  advertisement_id TEXT NOT NULL UNIQUE REFERENCES advertisements(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_code TEXT NOT NULL,
  package_name TEXT NOT NULL,
  -- Paystack amount is in the currency subunit (kobo for NGN).
  amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
  currency TEXT NOT NULL DEFAULT 'NGN',
  target_reach INTEGER NOT NULL CHECK (target_reach > 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'successful', 'failed', 'abandoned')),
  -- Most recent payment reference attempted for this order.
  reference TEXT,
  paid_at TEXT,
  verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  duration_days INTEGER NOT NULL DEFAULT 30,
  starts_at TEXT,
  ends_at TEXT,
  campaign_status TEXT NOT NULL DEFAULT 'scheduled',
  daily_delivery_allowance INTEGER NOT NULL DEFAULT 10,
  price_per_page_kobo INTEGER NOT NULL DEFAULT 649,
  estimated_pages INTEGER NOT NULL DEFAULT 1,
  estimated_cost_kobo INTEGER NOT NULL DEFAULT 0,
  free_ad_standing_id TEXT,
  legacy_cleared_at TEXT
);

INSERT INTO advertisement_orders_new (
  id, advertisement_id, owner_id, package_code, package_name, amount_kobo,
  currency, target_reach, status, reference, paid_at, verified_at,
  created_at, updated_at, duration_days, starts_at, ends_at, campaign_status,
  daily_delivery_allowance, price_per_page_kobo, estimated_pages,
  estimated_cost_kobo, free_ad_standing_id, legacy_cleared_at
)
SELECT
  id, advertisement_id, owner_id, package_code, package_name, amount_kobo,
  currency, target_reach, status, reference, paid_at, verified_at,
  created_at, updated_at, duration_days, starts_at, ends_at, campaign_status,
  daily_delivery_allowance, price_per_page_kobo, estimated_pages,
  estimated_cost_kobo, free_ad_standing_id, legacy_cleared_at
FROM advertisement_orders;

-- Drop the child first, then the parent, so no cascading delete can run.
DROP TABLE advertisement_payments;
DROP TABLE advertisement_orders;

ALTER TABLE advertisement_orders_new RENAME TO advertisement_orders;

CREATE TABLE advertisement_payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES advertisement_orders(id) ON DELETE CASCADE,
  advertisement_id TEXT NOT NULL REFERENCES advertisements(id) ON DELETE CASCADE,
  reference TEXT NOT NULL UNIQUE,
  amount_kobo INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'successful', 'failed', 'abandoned')),
  provider TEXT NOT NULL DEFAULT 'paystack',
  provider_transaction_id TEXT,
  channel TEXT,
  failure_reason TEXT NOT NULL DEFAULT '',
  -- Verified Paystack payload retained for auditing.
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  verified_at TEXT,
  updated_at TEXT NOT NULL,
  legacy_cleared_at TEXT
);

INSERT INTO advertisement_payments (
  id, order_id, advertisement_id, reference, amount_kobo, currency, status,
  provider, provider_transaction_id, channel, failure_reason, payload,
  created_at, verified_at, updated_at, legacy_cleared_at
)
SELECT
  id, order_id, advertisement_id, reference, amount_kobo, currency, status,
  provider, provider_transaction_id, channel, failure_reason, payload,
  created_at, verified_at, updated_at, legacy_cleared_at
FROM advertisement_payments_backup;

DROP TABLE advertisement_payments_backup;

CREATE INDEX IF NOT EXISTS advertisement_orders_owner_idx
  ON advertisement_orders(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS advertisement_orders_status_idx
  ON advertisement_orders(status);
CREATE INDEX IF NOT EXISTS advertisement_orders_campaign_idx
  ON advertisement_orders(campaign_status, ends_at);
CREATE INDEX IF NOT EXISTS advertisement_orders_sms_campaign_idx
  ON advertisement_orders(campaign_status, ends_at);
CREATE INDEX IF NOT EXISTS advertisement_orders_free_idx
  ON advertisement_orders(free_ad_standing_id);

CREATE INDEX IF NOT EXISTS advertisement_payments_order_idx
  ON advertisement_payments(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS advertisement_payments_ad_idx
  ON advertisement_payments(advertisement_id, created_at DESC);

-- Compensation credits can now be created for a tiered purchase too.
DROP TABLE IF EXISTS free_ad_standings_new;
CREATE TABLE free_ad_standings_new (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_order_id TEXT NOT NULL UNIQUE,
  original_advertisement_id TEXT NOT NULL,
  original_payment_id TEXT,
  package_code TEXT NOT NULL,
  package_name TEXT NOT NULL,
  package_price_kobo INTEGER NOT NULL DEFAULT 0,
  target_reach INTEGER NOT NULL DEFAULT 0,
  duration_days INTEGER NOT NULL DEFAULT 7,
  status TEXT NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'redeemed', 'void', 'review')),
  reason TEXT NOT NULL DEFAULT 'Platform disruption compensation.',
  review_note TEXT NOT NULL DEFAULT '',
  replacement_advertisement_id TEXT,
  claimed_at TEXT,
  redeemed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO free_ad_standings_new (
  id, owner_id, original_order_id, original_advertisement_id,
  original_payment_id, package_code, package_name, package_price_kobo,
  target_reach, duration_days, status, reason, review_note,
  replacement_advertisement_id, claimed_at, redeemed_at, created_at, updated_at
)
SELECT
  id, owner_id, original_order_id, original_advertisement_id,
  original_payment_id, package_code, package_name, package_price_kobo,
  target_reach, duration_days, status, reason, review_note,
  replacement_advertisement_id, claimed_at, redeemed_at, created_at, updated_at
FROM free_ad_standings;

DROP TABLE free_ad_standings;
ALTER TABLE free_ad_standings_new RENAME TO free_ad_standings;

CREATE INDEX IF NOT EXISTS free_ad_standings_owner_idx
  ON free_ad_standings(owner_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS free_ad_standings_replacement_idx
  ON free_ad_standings(replacement_advertisement_id);
