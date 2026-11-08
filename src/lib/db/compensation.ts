import 'server-only';

import { ApiError } from '@/lib/api';
import { all, isoNow, newId, one, run } from '@/lib/db/client';
import { getPackage } from '@/lib/packages';

/**
 * Free Ad Standing credits.
 *
 * The one-time migration 017 granted one credit for every verified paid order
 * that existed before the platform reset, including campaigns that had already
 * started delivering. Each credit preserves the exact package, target reach
 * and duration that was paid for, and only orders with a successful payment
 * qualify.
 *
 * For any later order, a claim still requires a campaign that never launched:
 *   - the order was verified as successful and has a paid timestamp;
 *   - exactly one successful payment is recorded for it;
 *   - no message for that advertisement was ever submitted to the provider;
 *   - the purchase has not already been compensated.
 *
 * Ambiguous payments (multiple successful charges, no verified payment row)
 * are reported for review and are never granted automatically.
 */

export type StandingStatus = 'available' | 'redeemed' | 'void' | 'review';

export type FreeAdStanding = {
  id: string;
  status: StandingStatus;
  originalOrderId: string;
  originalAdvertisementId: string;
  originalTitle: string;
  packageCode: string;
  packageName: string;
  packagePriceKobo: number;
  targetReach: number;
  durationDays: number;
  replacementAdvertisementId: string | null;
  claimedAt: string | null;
  redeemedAt: string | null;
  reviewNote: string;
};

type StandingRow = {
  id: string;
  owner_id: string;
  original_order_id: string;
  original_advertisement_id: string;
  original_payment_id: string | null;
  package_code: string;
  package_name: string;
  package_price_kobo: number;
  target_reach: number;
  duration_days: number;
  status: StandingStatus;
  reason: string;
  review_note: string;
  replacement_advertisement_id: string | null;
  claimed_at: string | null;
  redeemed_at: string | null;
  created_at: string;
  updated_at: string;
  original_title?: string | null;
};

type EligibleOrderRow = {
  order_id: string;
  advertisement_id: string;
  package_code: string;
  package_name: string;
  amount_kobo: number;
  target_reach: number;
  duration_days: number;
  paid_at: string | null;
  title: string;
  successful_payments: number;
  payment_rows: number;
  delivered_messages: number;
};

const DELIVERED_STATUSES = "('submitted','accepted','delivered')";

function serializeStanding(row: StandingRow): FreeAdStanding {
  return {
    id: row.id,
    status: row.status,
    originalOrderId: row.original_order_id,
    originalAdvertisementId: row.original_advertisement_id,
    originalTitle: row.original_title || '',
    packageCode: row.package_code,
    packageName: row.package_name,
    packagePriceKobo: Number(row.package_price_kobo) || 0,
    targetReach: Number(row.target_reach) || 0,
    durationDays: Number(row.duration_days) || 7,
    replacementAdvertisementId: row.replacement_advertisement_id || null,
    claimedAt: row.claimed_at,
    redeemedAt: row.redeemed_at,
    reviewNote: row.review_note || '',
  };
}

const STANDING_SELECT = `
  SELECT f.*, a.title AS original_title
    FROM free_ad_standings f
    LEFT JOIN advertisements a ON a.id = f.original_advertisement_id
`;

/**
 * Paid purchases that never reached a single recipient. The caller still has
 * to check that the payment is unambiguous before granting anything.
 */
async function eligibleOrders(ownerId: string) {
  return all<EligibleOrderRow>(
    `SELECT o.id AS order_id, o.advertisement_id, o.package_code, o.package_name,
            o.amount_kobo, o.target_reach, o.duration_days, o.paid_at,
            a.title,
            (SELECT COUNT(*) FROM advertisement_payments p
              WHERE p.order_id = o.id AND p.status = 'successful') AS successful_payments,
            (SELECT COUNT(*) FROM advertisement_payments p
              WHERE p.order_id = o.id) AS payment_rows,
            (SELECT COUNT(*) FROM sms_messages m
              WHERE m.advertisement_id = o.advertisement_id
                AND m.status IN ${DELIVERED_STATUSES}) AS delivered_messages
       FROM advertisement_orders o
       JOIN advertisements a ON a.id = o.advertisement_id
      WHERE o.owner_id = ?
        AND o.status = 'successful'
        AND o.paid_at IS NOT NULL
        AND o.free_ad_standing_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM free_ad_standings f WHERE f.original_order_id = o.id)
      ORDER BY o.paid_at ASC`,
    [ownerId],
  );
}

function isClean(order: EligibleOrderRow) {
  return Number(order.delivered_messages) === 0 && Number(order.successful_payments) === 1;
}

export async function listOwnerStandings(ownerId: string) {
  const rows = await all<StandingRow>(
    `${STANDING_SELECT} WHERE f.owner_id = ? AND f.status IN ('available','redeemed','review')
      ORDER BY f.created_at DESC`,
    [ownerId],
  );
  return rows.map(serializeStanding);
}

export async function getCompensationSummary(ownerId: string) {
  const [standings, orders] = await Promise.all([listOwnerStandings(ownerId), eligibleOrders(ownerId)]);
  const availableStandings = standings.filter((item) => item.status === 'available');
  const available = availableStandings[0] || null;
  const redeemed = standings.find((item) => item.status === 'redeemed') || null;
  const review = standings.find((item) => item.status === 'review') || null;
  const clean = orders.filter(isClean);
  const ambiguous = orders.filter((item) => !isClean(item));

  return {
    eligible: availableStandings.length > 0 || clean.length > 0,
    eligibleCount: clean.length,
    available,
    availableCount: availableStandings.length,
    availableStandings,
    redeemed,
    reviewRequired: Boolean(review) || (ambiguous.length > 0 && clean.length === 0),
    reviewNote:
      review?.reviewNote ||
      (ambiguous.length
        ? 'We found a paid advertisement with an unclear payment record. Our team will review it before granting a credit.'
        : ''),
    message:
      availableStandings.length > 0
        ? 'Your previous paid campaign has been credited as a complimentary replacement at the same package level and recipient quantity.'
        : clean.length > 0
          ? 'A verified paid campaign qualifies for a complimentary replacement at the same package level and recipient quantity.'
          : '',
  };
}

/**
 * Claims one standing for the oldest qualifying purchase. The UNIQUE constraint
 * on original_order_id makes a double click (or two concurrent requests) safe:
 * a second insert is ignored and the existing standing is returned.
 */
export async function claimFreeAdStanding(ownerId: string) {
  const existing = await one<StandingRow>(
    `${STANDING_SELECT} WHERE f.owner_id = ? AND f.status = 'available' LIMIT 1`,
    [ownerId],
  );
  if (existing) return { standing: serializeStanding(existing), alreadyClaimed: true };

  const orders = await eligibleOrders(ownerId);
  const clean = orders.filter(isClean);
  if (!clean.length) {
    if (orders.length) {
      throw new ApiError(
        409,
        'Your affected purchase needs a manual review before compensation can be granted. Our team has been notified.',
      );
    }
    throw new ApiError(409, 'No qualifying purchase was found for this account.');
  }

  const order = clean[0];
  const selectedPackage = getPackage(order.package_code);
  const now = isoNow();
  await run(
    `INSERT OR IGNORE INTO free_ad_standings
      (id, owner_id, original_order_id, original_advertisement_id, original_payment_id,
       package_code, package_name, package_price_kobo, target_reach, duration_days,
       status, reason, claimed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'available', ?, ?, ?, ?)`,
    [
      newId(),
      ownerId,
      order.order_id,
      order.advertisement_id,
      order.package_code,
      order.package_name || selectedPackage?.name || 'Advertising package',
      Math.max(0, Number(order.amount_kobo) || 0),
      Math.max(1, Number(order.target_reach) || selectedPackage?.targetReach || 100),
      Math.max(1, Number(order.duration_days) || selectedPackage?.durationDays || 7),
      'Your previous paid campaign qualifies for a complimentary replacement at the same package level and recipient quantity.',
      now,
      now,
      now,
    ],
  );

  const standing = await one<StandingRow>(
    `${STANDING_SELECT} WHERE f.original_order_id = ?`,
    [order.order_id],
  );
  if (!standing) throw new ApiError(500, 'Could not record the free advertisement placement.');
  return { standing: serializeStanding(standing), alreadyClaimed: false };
}

/** Reads a standing that is ready to be used by a replacement advertisement. */
export async function getAvailableStanding(ownerId: string, standingId: string) {
  const row = await one<StandingRow>(
    `${STANDING_SELECT} WHERE f.id = ? AND f.owner_id = ? AND f.status = 'available'`,
    [standingId, ownerId],
  );
  return row ? serializeStanding(row) : null;
}
