import 'server-only';

import { all, isoNow, newId, run } from '@/lib/db/client';
import { deleteObject } from '@/lib/storage/r2';

/** Uploads that were never attached are removed after this window. */
const ABANDONED_UPLOAD_HOURS = 24;

export async function recordUpload(input: {
  ownerId: string;
  key: string;
  kind: 'image' | 'video';
  mimeType: string;
  size: number;
}) {
  const now = isoNow();
  await run(
    `INSERT OR IGNORE INTO advertisement_uploads
      (id, owner_id, object_key, kind, mime_type, size_bytes, attached_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
    [newId(), input.ownerId, input.key, input.kind, input.mimeType, input.size, now],
  );
}

/** Marks every key as owned by an advertisement so cleanup leaves it alone. */
export async function markUploadsAttached(ownerId: string, keys: string[]) {
  const now = isoNow();
  for (const key of keys) {
    await run(
      `UPDATE advertisement_uploads SET attached_at = ? WHERE owner_id = ? AND object_key = ?`,
      [now, ownerId, key],
    );
  }
}

/** Forgets a creative that was removed, so its object can be deleted. */
export async function releaseUploads(keys: string[]) {
  for (const key of keys) {
    await run('DELETE FROM advertisement_uploads WHERE object_key = ?', [key]);
  }
}

/**
 * Deletes media the advertiser uploaded but never attached. Runs opportunistically
 * on the next upload so an abandoned draft does not leave orphaned R2 objects.
 */
export async function purgeAbandonedUploads(ownerId: string) {
  const cutoff = new Date(Date.now() - ABANDONED_UPLOAD_HOURS * 60 * 60 * 1000).toISOString();
  const rows = await all<{ object_key: string }>(
    `SELECT object_key FROM advertisement_uploads
      WHERE owner_id = ? AND attached_at IS NULL AND created_at < ?
      ORDER BY created_at ASC LIMIT 25`,
    [ownerId, cutoff],
  );
  for (const row of rows) {
    await deleteObject(row.object_key);
    await run('DELETE FROM advertisement_uploads WHERE object_key = ?', [row.object_key]);
  }
}
