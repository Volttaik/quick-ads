import 'server-only';

import { ApiError } from '@/lib/api';
import { all, isoNow, run } from '@/lib/db/client';
import type { Review } from '@/lib/types';

type ReviewRow = {
  id: string;
  advertisement_id: string;
  owner_id: string;
  reviewer_name: string;
  rating: number;
  body: string;
  reply: string | null;
  created_at: string;
  replied_at: string | null;
  ad_title?: string;
};

export async function listReviews(ownerId: string) {
  const rows = await all<ReviewRow>(
    `SELECT r.*, a.title AS ad_title FROM reviews r
     JOIN advertisements a ON a.id = r.advertisement_id
     WHERE r.owner_id = ? ORDER BY r.created_at DESC`,
    [ownerId],
  );
  return rows.map<Review>((row) => ({
    id: row.id,
    adId: row.advertisement_id,
    adTitle: row.ad_title,
    name: row.reviewer_name,
    rating: row.rating,
    text: row.body,
    date: row.created_at,
    reply: row.reply || undefined,
  }));
}

export async function replyToReview(ownerId: string, id: string, reply: string) {
  const result = await run(
    'UPDATE reviews SET reply = ?, replied_at = ? WHERE id = ? AND owner_id = ?',
    [reply.trim(), isoNow(), id, ownerId],
  );
  if (result.rowsAffected === 0) throw new ApiError(404, 'Review not found.');
}
