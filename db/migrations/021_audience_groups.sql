-- ============================================================================
-- 021: audience phone groups
--
-- The contact roster is chunked into fixed-size groups so a campaign draws from
-- the groups used longest ago instead of messaging the same numbers first.
-- Groups are a view of the roster: membership is rebuilt from sms_contacts and
-- never replaces or rewrites contact data.
-- ============================================================================

-- How many numbers one group holds. Ten by default; the admin can change it and
-- the groups rebuild on the next dispatch.
ALTER TABLE sms_settings ADD COLUMN audience_group_size INTEGER NOT NULL DEFAULT 10;

CREATE TABLE IF NOT EXISTS sms_audience_groups (
  id TEXT PRIMARY KEY,
  -- 1-based position in the roster, used for stable rotation order.
  ordinal INTEGER NOT NULL,
  name TEXT NOT NULL,
  member_count INTEGER NOT NULL DEFAULT 0,
  -- The group size this build was made with, so a settings change triggers a
  -- rebuild.
  group_size INTEGER NOT NULL DEFAULT 10,
  -- Set when the group last received a campaign message; NULL means never used.
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS sms_audience_groups_ordinal_idx
  ON sms_audience_groups(ordinal);

CREATE TABLE IF NOT EXISTS sms_audience_group_members (
  group_id TEXT NOT NULL REFERENCES sms_audience_groups(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  -- Position inside the group, preserved from the roster order.
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (group_id, contact_id)
);

-- A number belongs to exactly one group.
CREATE UNIQUE INDEX IF NOT EXISTS sms_audience_group_member_contact_idx
  ON sms_audience_group_members(contact_id);

CREATE INDEX IF NOT EXISTS sms_audience_group_member_group_idx
  ON sms_audience_group_members(group_id, position);
