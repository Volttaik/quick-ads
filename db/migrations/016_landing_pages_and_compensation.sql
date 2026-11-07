-- Public advertisement landing pages, advertiser sender name and the free-ad
-- compensation ledger.
--
-- This migration is additive. It does not touch customer accounts, packages,
-- payments, orders or delivery history.

-- The name shown in the SMS introduction and on the public advertisement page.
-- Existing rows inherit the business name on the account (or the owner's name
-- when no business name was recorded).
ALTER TABLE advertisements ADD COLUMN business_name TEXT NOT NULL DEFAULT '';

UPDATE advertisements
   SET business_name = COALESCE(
     NULLIF((SELECT business FROM users WHERE users.id = advertisements.owner_id), ''),
     (SELECT name FROM users WHERE users.id = advertisements.owner_id),
     ''
   )
 WHERE business_name = '';

-- One row per advertisement page view. A visitor is counted once per UTC day,
-- so a refresh cannot inflate the number while a genuine return visit still
-- counts. The visitor hash is derived from the request and never stores an IP.
CREATE TABLE IF NOT EXISTS advertisement_views (
  id TEXT PRIMARY KEY,
  advertisement_id TEXT NOT NULL REFERENCES advertisements(id) ON DELETE CASCADE,
  visitor_hash TEXT NOT NULL,
  viewed_on TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (advertisement_id, visitor_hash, viewed_on)
);

CREATE INDEX IF NOT EXISTS advertisement_views_ad_idx
  ON advertisement_views(advertisement_id, viewed_on DESC);

-- Free Ad Standing: one complimentary placement granted for a paid campaign
-- that never launched. The row is the audit trail back to the original
-- purchase; original orders and payments are never modified.
--
--   available -> claimed and ready to be used for a replacement advertisement
--   redeemed  -> consumed by a replacement advertisement (never reusable)
--   void      -> withdrawn by the owner after review
--   review    -> ambiguous purchase, held for manual review (never granted)
CREATE TABLE IF NOT EXISTS free_ad_standings (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_order_id TEXT NOT NULL UNIQUE,
  original_advertisement_id TEXT NOT NULL,
  original_payment_id TEXT,
  package_code TEXT NOT NULL CHECK (package_code IN ('small', 'medium', 'mega')),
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

CREATE INDEX IF NOT EXISTS free_ad_standings_owner_idx
  ON free_ad_standings(owner_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS free_ad_standings_replacement_idx
  ON free_ad_standings(replacement_advertisement_id);

-- Links a complimentary order back to the standing that paid for it, so the
-- replacement campaign and its financial audit trail stay connected.
ALTER TABLE advertisement_orders ADD COLUMN free_ad_standing_id TEXT;
CREATE INDEX IF NOT EXISTS advertisement_orders_free_idx
  ON advertisement_orders(free_ad_standing_id);
