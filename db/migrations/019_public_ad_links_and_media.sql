-- ============================================================================
-- 019: clean public advertisement URLs and multi-media uploads
--
-- Additive only. Advertisements keep their ids; a readable username/slug pair
-- is added so a link can be shared as /@advertiser/ad/advertisement-slug while
-- every existing /a/<id> link keeps working through a redirect.
--
-- Usernames and slugs are backfilled (and their unique indexes created) by the
-- paired code migration in src/lib/db/public-ids.ts, which needs real slug
-- generation and per-advertiser de-duplication that plain SQL cannot express.
-- ============================================================================

-- Stable, readable advertiser handle used in every public link.
ALTER TABLE users ADD COLUMN username TEXT;

-- Stable, readable advertisement slug. Generated from the title on creation and
-- never changed afterwards, so a shared link keeps working when an
-- advertisement is edited.
ALTER TABLE advertisements ADD COLUMN slug TEXT;

-- Every presigned upload is recorded so abandoned uploads can be cleaned up
-- instead of leaving orphaned objects in Cloudflare R2.
--
--   attached_at IS NULL -> presigned but not yet part of an advertisement
--   attached_at != NULL -> referenced by advertisement_media
CREATE TABLE IF NOT EXISTS advertisement_uploads (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  attached_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS advertisement_uploads_owner_idx
  ON advertisement_uploads(owner_id, attached_at, created_at);

-- Media lookups by object key power the private/public media route.
CREATE INDEX IF NOT EXISTS advertisement_media_key_idx
  ON advertisement_media(object_key);
