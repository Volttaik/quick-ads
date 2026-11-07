-- Paid advertising packages. An advertisement cannot enter the distribution
-- queue until a Paystack transaction has been verified server-side.
--
-- Package details are snapshotted on the order (name, price, target) so a
-- future price change never rewrites an existing campaign or payment record.
-- Existing submissions are intentionally left without an order: they were
-- distributed before paid campaigns existed and remain grandfathered.

CREATE TABLE IF NOT EXISTS advertisement_orders (
  id TEXT PRIMARY KEY,
  advertisement_id TEXT NOT NULL UNIQUE REFERENCES advertisements(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_code TEXT NOT NULL CHECK (package_code IN ('small', 'medium', 'mega')),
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
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS advertisement_orders_owner_idx
  ON advertisement_orders(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS advertisement_orders_status_idx
  ON advertisement_orders(status);

CREATE TABLE IF NOT EXISTS advertisement_payments (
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
  -- Verified Paystack payload, retained for auditing.
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  verified_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS advertisement_payments_order_idx
  ON advertisement_payments(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS advertisement_payments_ad_idx
  ON advertisement_payments(advertisement_id, created_at DESC);

-- First-contact introduction tracking for individual WhatsApp recipients.
-- Kept separately from consent because operator-allowlisted recipients may
-- not exist in whatsapp_audience, and an introduction must never be repeated
-- after a restart.
CREATE TABLE IF NOT EXISTS whatsapp_contacts (
  phone TEXT PRIMARY KEY,
  intro_sent_at TEXT,
  intro_message_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
