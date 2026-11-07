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
  recipientId?: string;
}) {
  const now = isoNow();
  const day = now.slice(0, 10);
  const result = await run(
    `INSERT OR IGNORE INTO advertisement_clicks
      (id, advertisement_id, tracking_id, visitor_hash, clicked_on, destination, recipient_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      input.advertisementId,
      input.trackingId,
      input.visitorHash,
      day,
      String(input.destination || '').slice(0, 500),
      input.recipientId || null,
      now,
    ],
  );
  const total = await one<{ total: number }>(
    'SELECT COUNT(*) AS total FROM advertisement_clicks WHERE advertisement_id = ?',
    [input.advertisementId],
  );
  return { recorded: result.rowsAffected > 0, total: Number(total?.total) || 0 };
}

/**
 * Confirms that a recipient-attributed link was actually delivered in this
 * campaign before attributing a click to them. This keeps a guessed ID from
 * being accepted as a recipient click.
 */
export async function recipientReceivedAdvertisement(advertisementId: string, recipientId: string) {
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(recipientId)) return false;
  const row = await one<{ id: string }>(
    `SELECT d.id FROM advertisement_distributions d
      WHERE d.advertisement_id = ? AND d.recipient_id = ?
        AND d.destination_type = 'recipient'
        AND d.status IN ('sent', 'delivered', 'read')
      LIMIT 1`,
    [advertisementId, recipientId],
  );
  return Boolean(row);
}
