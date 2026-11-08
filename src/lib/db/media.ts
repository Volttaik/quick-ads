import 'server-only';

import { all, one, run } from '@/lib/db/client';
import { publicMediaUrl } from '@/lib/storage/r2';
import type { AdMedia } from '@/lib/types';

export type MediaRecord = {
  id: string;
  advertisement_id: string;
  kind: 'image' | 'video' | 'attachment';
  object_key: string;
  mime_type: string;
  size_bytes: number;
  sort_order: number;
  alt_text: string;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  is_public: number;
  created_at: string;
  updated_at: string;
};

export function serializeMedia(row: MediaRecord): AdMedia {
  return {
    id: row.id,
    key: row.object_key,
    url: publicMediaUrl(row.object_key),
    type: row.kind === 'video' ? 'video' : 'image',
    mimeType: row.mime_type,
    size: Number(row.size_bytes) || 0,
    sortOrder: Number(row.sort_order) || 0,
    altText: row.alt_text || '',
    width: row.width === null ? null : Number(row.width) || null,
    height: row.height === null ? null : Number(row.height) || null,
    durationSeconds: row.duration_seconds === null ? null : Number(row.duration_seconds) || null,
  };
}

export async function mediaForAdvertisement(advertisementId: string) {
  const rows = await all<MediaRecord>(
    `SELECT * FROM advertisement_media
      WHERE advertisement_id = ? AND is_public = 1
      ORDER BY sort_order ASC, created_at ASC`,
    [advertisementId],
  );
  return rows.map(serializeMedia);
}

export async function mediaForAdvertisements(advertisementIds: string[]) {
  const map = new Map<string, AdMedia[]>();
  if (!advertisementIds.length) return map;
  const placeholders = advertisementIds.map(() => '?').join(',');
  const rows = await all<MediaRecord>(
    `SELECT * FROM advertisement_media
      WHERE advertisement_id IN (${placeholders}) AND is_public = 1
      ORDER BY advertisement_id ASC, sort_order ASC, created_at ASC`,
    advertisementIds,
  );
  for (const row of rows) {
    const list = map.get(row.advertisement_id) || [];
    list.push(serializeMedia(row));
    map.set(row.advertisement_id, list);
  }
  return map;
}

export async function mediaKeysForAdvertisement(advertisementId: string) {
  const rows = await all<{ object_key: string }>(
    'SELECT object_key FROM advertisement_media WHERE advertisement_id = ?',
    [advertisementId],
  );
  return rows.map((row) => row.object_key);
}

/** Removes presigned uploads that were never attached to an advertisement. */
export async function cleanupAbandonedUploads(limit = 50) {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const rows = await all<{ id: string; object_key: string }>(
    `SELECT id, object_key FROM media_upload_intents
      WHERE namespace = 'ads' AND used_at IS NULL AND created_at < ?
      ORDER BY created_at ASC LIMIT ?`,
    [cutoff, Math.min(200, Math.max(1, limit))],
  );
  if (!rows.length) return { checked: 0, removed: 0 };
  const { deleteMediaObject, storageIsConfigured } = await import('@/lib/storage/r2');
  if (!storageIsConfigured()) return { checked: rows.length, removed: 0 };
  let removed = 0;
  for (const row of rows) {
    try {
      await deleteMediaObject(row.object_key);
      await run('DELETE FROM media_upload_intents WHERE id = ?', [row.id]);
      removed += 1;
    } catch {
      // Leave the intent for the next run; a transient R2 error must not stop
      // the delivery worker.
    }
  }
  return { checked: rows.length, removed };
}

export async function markUploadsClaimed(ownerId: string, keys: string[]) {
  if (!keys.length) return;
  await Promise.all(
    keys.map((key) =>
      run(
        'UPDATE media_upload_intents SET used_at = COALESCE(used_at, ?) WHERE owner_id = ? AND object_key = ?',
        [new Date().toISOString(), ownerId, key],
      ).catch(() => undefined),
    ),
  );
}

export async function mediaBelongsToOtherAdvertisement(key: string, advertisementId: string) {
  return Boolean(
    await one<{ id: string }>(
      'SELECT id FROM advertisement_media WHERE object_key = ? AND advertisement_id != ? LIMIT 1',
      [key, advertisementId],
    ),
  );
}
