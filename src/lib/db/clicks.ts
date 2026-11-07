import 'server-only';

import { isoNow, newId, one, run } from '@/lib/db/client';

export async function getClickTarget(advertisementId: string) {
  return one<{ website_url: string; contact_phone: string }>(
    'SELECT website_url, contact_phone FROM advertisements WHERE id = ?',
    [advertisementId],
  );
}

/**
 * Records one genuine click per visitor per campaign per UTC day. A browser
 * refresh on the same day cannot inflate the number, while a real return visit
 * on another day is still visible.
 */
export async function recordCampaignClick(input: {
  advertisementId: string;
  trackingId: string;
  visitorHash: string;
  destination: string;
}) {
  const now = isoNow();
  const day = now.slice(0, 10);
  const result = await run(
    `INSERT OR IGNORE INTO advertisement_clicks
      (id, advertisement_id, tracking_id, visitor_hash, clicked_on, destination, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      input.advertisementId,
      input.trackingId,
      input.visitorHash,
      day,
      String(input.destination || '').slice(0, 500),
      now,
    ],
  );
  const total = await one<{ total: number }>(
    'SELECT COUNT(*) AS total FROM advertisement_clicks WHERE advertisement_id = ?',
    [input.advertisementId],
  );
  return { recorded: result.rowsAffected > 0, total: Number(total?.total) || 0 };
}
