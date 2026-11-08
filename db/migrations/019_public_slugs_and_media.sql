-- ============================================================================
-- 019: public identities, stable advertisement slugs and ordered media
--
-- Public advertisement links move from /a/<uuid> to:
--   /@username/ad/<readable-slug>
--
-- Existing users and advertisements receive a deterministic, readable value so
-- old rows are immediately addressable. Existing /a/<uuid> links redirect to
-- the new canonical URL; no advertisement, payment or delivery history changes.
-- ============================================================================

ALTER TABLE users ADD COLUMN username TEXT;

-- Backfill a readable username from the business name (or account name), with
-- a short id suffix so the unique index cannot fail on duplicate businesses.
UPDATE users
   SET username =
     COALESCE(
       NULLIF(
         lower(substr(
           replace(replace(replace(replace(replace(replace(replace(
             trim(COALESCE(NULLIF(business, ''), name, 'business')),
           ' ', '-'), '''', ''), '"', ''), '/', '-'), '\', '-'), '.', ''), ',', ''),
         1, 24)
         ),
         ''
       ),
       'business'
     ) || '-' || lower(substr(replace(id, '-', ''), 1, 8))
 WHERE username IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS users_username_idx ON users(username);

ALTER TABLE advertisements ADD COLUMN slug TEXT;

-- Slugs are generated from the title. The short id suffix keeps the backfill
-- deterministic and unique even when two advertisements share a title.
UPDATE advertisements
   SET slug =
     COALESCE(
       NULLIF(
         lower(substr(
           replace(replace(replace(replace(replace(replace(replace(
             trim(title),
           ' ', '-'), '''', ''), '"', ''), '/', '-'), '\', '-'), '.', ''), ',', ''),
         1, 60)
         ),
         ''
       ),
       'advertisement'
     ) || '-' || lower(substr(replace(id, '-', ''), 1, 10))
 WHERE slug IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS advertisements_owner_slug_idx
  ON advertisements(owner_id, slug);
CREATE INDEX IF NOT EXISTS advertisements_slug_idx ON advertisements(slug);

-- Media was already relational (advertisement_media). These columns carry the
-- public presentation metadata without changing existing object keys.
ALTER TABLE advertisement_media ADD COLUMN alt_text TEXT NOT NULL DEFAULT '';
ALTER TABLE advertisement_media ADD COLUMN width INTEGER;
ALTER TABLE advertisement_media ADD COLUMN height INTEGER;
ALTER TABLE advertisement_media ADD COLUMN duration_seconds REAL;
ALTER TABLE advertisement_media ADD COLUMN is_public INTEGER NOT NULL DEFAULT 1;
ALTER TABLE advertisement_media ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

UPDATE advertisement_media SET updated_at = created_at WHERE updated_at = '';

CREATE UNIQUE INDEX IF NOT EXISTS advertisement_media_object_idx
  ON advertisement_media(object_key);

-- Every presigned upload is recorded before the browser can write bytes. Ads
-- only claim an intent after the object has been verified; the cron worker can
-- then remove abandoned ad uploads instead of leaving orphaned R2 objects.
CREATE TABLE IF NOT EXISTS media_upload_intents (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL UNIQUE,
  namespace TEXT NOT NULL DEFAULT 'ads',
  kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS media_upload_intents_owner_idx
  ON media_upload_intents(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS media_upload_intents_unused_idx
  ON media_upload_intents(used_at, created_at);
