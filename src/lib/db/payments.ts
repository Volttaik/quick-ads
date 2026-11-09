import 'server-only';

import { ApiError } from '@/lib/api';
import { isoNow, newId, one, run } from '@/lib/db/client';
import { createNotification } from '@/lib/db/notifications';
import {
  CURRENCY,
  amountKobo,
  getCurrentPackage,
  getPackage,
  packageSnapshot,
  resolvePackageForOrder,
  type AdvertisingPackage,
  type LegacyPackageCode,
  type PackageCode,
} from '@/lib/packages';
import {
  initializeTransaction,
  metadataOrderId,
  verifyTransaction,
} from '@/lib/payments/paystack';
import { campaignEnd, recordCampaignEvent } from '@/lib/db/campaigns';
import { estimateCampaign } from '@/lib/db/submissions';
import { runBatchWorker } from '@/lib/sms/batch-worker';
import { scheduleNextWorkerRun } from '@/lib/sms/worker-chain';
import { getSmsSettings } from '@/lib/db/sms-settings';
import { advertisementPublicLink } from '@/lib/db/public-link';

export type PaymentStatus = 'pending' | 'successful' | 'failed' | 'abandoned';

export type OrderRow = {
  id: string;
  advertisement_id: string;
  owner_id: string;
  package_code: PackageCode | LegacyPackageCode;
  package_name: string;
  amount_kobo: number;
  currency: string;
  target_reach: number;
  duration_days: number;
  starts_at: string | null;
  ends_at: string | null;
  campaign_status: string;
  status: PaymentStatus;
  reference: string | null;
  paid_at: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PaymentRow = {
  id: string;
  order_id: string;
  advertisement_id: string;
  reference: string;
  amount_kobo: number;
  currency: string;
  status: PaymentStatus;
  provider: string;
  provider_transaction_id: string | null;
  channel: string | null;
  failure_reason: string;
  payload: string;
  created_at: string;
  verified_at: string | null;
  updated_at: string;
};

type PayableAdRow = {
  id: string;
  owner_id: string;
  title: string;
  status: string;
  archived_at: string | null;
  email: string;
  description: string;
  website_url: string;
  contact_phone: string;
  media_count: number;
  submission_count: number;
};

export function orderInsertStatement(input: {
  advertisementId: string;
  ownerId: string;
  package: AdvertisingPackage;
  now: string;
}): { sql: string; args: Array<string | number> } {
  return {
    sql: `INSERT INTO advertisement_orders
      (id, advertisement_id, owner_id, package_code, package_name, amount_kobo,
       currency, target_reach, duration_days, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    args: [
      newId(),
      input.advertisementId,
      input.ownerId,
      input.package.code,
      input.package.name,
      amountKobo(input.package.price),
      CURRENCY,
      input.package.targetReach,
      input.package.durationDays,
      input.now,
      input.now,
    ],
  };
}

export async function getOrderByAd(advertisementId: string) {
  return one<OrderRow>('SELECT * FROM advertisement_orders WHERE advertisement_id = ?', [
    advertisementId,
  ]);
}

export async function getOrderById(id: string) {
  return one<OrderRow>('SELECT * FROM advertisement_orders WHERE id = ?', [id]);
}

/**
 * Sets the purchased distribution window once, on verified payment. Replayed
 * callbacks keep the original dates and never reactivate an expired campaign.
 */
async function ensureCampaignWindow(order: OrderRow, now: string) {
  const durationDays =
    Number(order.duration_days) || getPackage(order.package_code)?.durationDays || 30;
  const startsAt = order.starts_at || order.paid_at || now;
  const endsAt = order.ends_at || campaignEnd(startsAt, durationDays);
  await run(
    `UPDATE advertisement_orders
        SET duration_days = ?, starts_at = ?, ends_at = ?,
            campaign_status = CASE
              WHEN campaign_status IN ('expired', 'completed', 'failed', 'cancelled') THEN campaign_status
              ELSE 'active'
            END,
            updated_at = ?
      WHERE id = ?`,
    [durationDays, startsAt, endsAt, now, order.id],
  );
  await recordCampaignEvent({
    advertisementId: order.advertisement_id,
    eventType: 'campaign_activated',
    eventKey: `campaign_activated:${order.id}`,
    metadata: {
      packageName: order.package_name,
      targetReach: Number(order.target_reach) || 0,
      durationDays,
      startsAt,
      endsAt,
    },
    at: startsAt,
  });
  return { durationDays, startsAt, endsAt };
}

function assertPayable(ad: PayableAdRow | null) {
  if (!ad) throw new ApiError(404, 'Advertisement not found.');
  if (ad.archived_at || ad.status === 'archived') {
    throw new ApiError(409, 'This advertisement has been cancelled.');
  }
}

/**
 * Records how many SMS pages the copy will consume. The catalogue price is
 * never changed; this snapshot powers the margin report and the budget guard
 * that stops a campaign before provider cost exceeds the amount paid.
 */
async function snapshotSmsPricing(advertisementId: string, orderId: string) {
  const ad = await one<{
    title: string;
    description: string;
    sms_message: string;
    business_name: string;
    website_url: string;
    contact_phone: string;
  }>(
    'SELECT title, description, sms_message, business_name, website_url, contact_phone FROM advertisements WHERE id = ?',
    [advertisementId],
  );
  if (!ad) return;
  const settings = await getSmsSettings();
  const order = await one<{ target_reach: number; amount_kobo: number }>(
    'SELECT target_reach, amount_kobo FROM advertisement_orders WHERE id = ?',
    [orderId],
  );
  const estimate = estimateCampaign({
    businessName: ad.business_name,
    adUrl: await advertisementPublicLink(advertisementId),
    websiteUrl: ad.website_url,
    smsMessage: ad.sms_message,
    recipients: Number(order?.target_reach) || 0,
    priceKobo: Number(order?.amount_kobo) || 0,
    costPerPageKobo: settings.costPerPageKobo,
  });
  await run(
    `UPDATE advertisement_orders
        SET price_per_page_kobo = ?, estimated_pages = ?, estimated_cost_kobo = ?, updated_at = ?
      WHERE id = ?`,
    [settings.costPerPageKobo, estimate.pages, estimate.estimatedCostKobo, isoNow(), orderId],
  );
}

/**
 * Creates or reuses the order for an advertisement and starts a fresh Paystack
 * transaction. A failed or abandoned attempt never changes the advertisement;
 * retrying simply creates a new reference for the same order.
 */
export async function startPayment(input: {
  ownerId: string;
  advertisementId: string;
  packageCode?: PackageCode;
  callbackUrl: string;
}) {
  const ad = await one<PayableAdRow>(
    `SELECT a.id, a.owner_id, a.title, a.status, a.archived_at, u.email,
      a.description, a.website_url, a.contact_phone,
      (SELECT COUNT(*) FROM advertisement_media m WHERE m.advertisement_id = a.id) AS media_count,
      (SELECT COUNT(*) FROM advertisement_submissions s WHERE s.advertisement_id = a.id) AS submission_count
     FROM advertisements a JOIN users u ON u.id = a.owner_id
     WHERE a.id = ? AND a.owner_id = ?`,
    [input.advertisementId, input.ownerId],
  );
  assertPayable(ad);

  const existing = await getOrderByAd(input.advertisementId);
  if (existing?.status === 'successful') {
    throw new ApiError(409, 'This campaign is already paid for.');
  }
  // Legacy submissions were distributed before payments existed and must not
  // suddenly require a payment (or allow a second, duplicate campaign).
  if (!existing && Number(ad!.submission_count) > 0) {
    throw new ApiError(409, 'This advertisement has already been submitted.');
  }

  const requested = input.packageCode ? getCurrentPackage(input.packageCode) : null;
  if (input.packageCode && !requested) {
    throw new ApiError(422, 'Choose a valid advertising package.');
  }
  // Retired packages are repriced from the live catalogue before payment.
  const packageFromOrder = existing
    ? resolvePackageForOrder(existing.package_code)
    : null;
  const selected = requested || packageFromOrder;
  if (!selected) throw new ApiError(422, 'Choose an advertising package before paying.');

  const now = isoNow();
  if (!existing) {
    const insert = orderInsertStatement({
      advertisementId: input.advertisementId,
      ownerId: input.ownerId,
      package: selected,
      now,
    });
    await run(insert.sql, insert.args);
  } else if (
    // A successful order already threw above, so only unpaid orders reach here.
    selected.code !== existing.package_code ||
    Number(existing.amount_kobo) !== amountKobo(selected.price)
  ) {
    // The package may only change while the order is unpaid; the snapshot is
    // replaced together with the amount and target. An unpaid order created
    // before a price change is repriced from the live catalogue so it can
    // never be bought at the old price. Paid orders are never touched.
    await run(
      `UPDATE advertisement_orders
          SET package_code = ?, package_name = ?, amount_kobo = ?, target_reach = ?,
              duration_days = ?, status = 'pending', updated_at = ?
        WHERE id = ? AND status != 'successful'`,
      [
        selected.code,
        selected.name,
        amountKobo(selected.price),
        selected.targetReach,
        selected.durationDays,
        now,
        existing.id,
      ],
    );
  }

  const order = await getOrderByAd(input.advertisementId);
  if (!order) throw new ApiError(500, 'Could not create the campaign order.');
  await snapshotSmsPricing(input.advertisementId, order.id).catch(() => undefined);
  if (order.status === 'successful') {
    throw new ApiError(409, 'This campaign is already paid for.');
  }

  const reference = `qa_${order.id.replace(/-/g, '').slice(0, 10)}_${Date.now().toString(36)}_${newId()
    .replace(/-/g, '')
    .slice(0, 8)}`;
  const paymentId = newId();
  await run(
    `INSERT INTO advertisement_payments
      (id, order_id, advertisement_id, reference, amount_kobo, currency, status,
       provider, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', 'paystack', ?, ?)`,
    [
      paymentId,
      order.id,
      input.advertisementId,
      reference,
      order.amount_kobo,
      order.currency,
      now,
      now,
    ],
  );
  await run(
    `UPDATE advertisement_orders SET reference = ?, status = 'pending', updated_at = ?
      WHERE id = ?`,
    [reference, now, order.id],
  );

  try {
    const initialized = await initializeTransaction({
      email: ad!.email,
      amountKobo: order.amount_kobo,
      currency: order.currency,
      reference,
      callbackUrl: input.callbackUrl,
      metadata: {
        orderId: order.id,
        advertisementId: input.advertisementId,
        packageCode: order.package_code,
        ownerId: input.ownerId,
      },
    });
    await run(
      `UPDATE advertisement_payments SET provider_transaction_id = ?, updated_at = ?
        WHERE id = ?`,
      [initialized.access_code || null, isoNow(), paymentId],
    );
    return {
      order,
      reference,
      authorizationUrl: initialized.authorization_url,
      accessCode: initialized.access_code,
      package: {
        ...packageSnapshot(selected),
        // The order snapshot is authoritative for an existing order.
        name: order.package_name,
        price: Number(order.amount_kobo) / 100,
        amountKobo: Number(order.amount_kobo),
        targetReach: Number(order.target_reach),
      },
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Paystack initialization failed.';
    await run(
      `UPDATE advertisement_payments SET status = 'failed', failure_reason = ?, updated_at = ?
        WHERE id = ? AND status = 'pending'`,
      [reason.slice(0, 500), isoNow(), paymentId],
    );
    throw error;
  }
}

async function ensureQueued(advertisementId: string, ownerId: string, now: string) {
  // advertisement_submissions.advertisement_id is UNIQUE, so a repeated
  // webhook or callback can never create a second queue entry.
  await run(
    `INSERT OR IGNORE INTO advertisement_submissions
      (id, advertisement_id, owner_id, status, submitted_at, available_at, created_at, updated_at)
     VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)`,
    [newId(), advertisementId, ownerId, now, now, now, now],
  );
  await run(
    `UPDATE advertisements SET status = 'pending', updated_at = ?
      WHERE id = ? AND archived_at IS NULL AND status != 'active'`,
    [now, advertisementId],
  );
}

async function markPaymentStatus(
  reference: string,
  status: PaymentStatus,
  input: { reason?: string; payload?: string; transaction?: Record<string, unknown> } = {},
) {
  await run(
    `UPDATE advertisement_payments
        SET status = ?, failure_reason = ?, payload = COALESCE(?, payload), updated_at = ?
      WHERE reference = ? AND status = 'pending'`,
    [
      status,
      (input.reason || '').slice(0, 500),
      input.payload || null,
      isoNow(),
      reference,
    ],
  );
}

/**
 * Independently verifies a reference with Paystack and settles the order.
 * This is the only path that marks a campaign paid; neither the browser
 * callback nor the webhook payload is trusted on its own.
 */
export async function verifyPayment(reference: string, ownerId?: string) {
  const payment = await one<PaymentRow>(
    'SELECT * FROM advertisement_payments WHERE reference = ?',
    [reference],
  );
  if (!payment) return { status: 'unknown' as const, reference };

  const order = await getOrderById(payment.order_id);
  if (!order) return { status: 'unknown' as const, reference };
  if (ownerId && order.owner_id !== ownerId) {
    throw new ApiError(404, 'Payment not found.');
  }

  if (payment.status === 'successful') {
    // Repair a missing queue row for an already verified payment, but never
    // create a second submission or change the recorded amount.
    if (order.status === 'successful') {
      await ensureCampaignWindow(order, isoNow());
      await ensureQueued(order.advertisement_id, order.owner_id, isoNow());
    }
    return {
      status: 'successful' as const,
      reference,
      order,
      advertisementId: order.advertisement_id,
      duplicate: false,
      alreadyProcessed: true,
    };
  }

  let transaction;
  try {
    transaction = await verifyTransaction(reference);
  } catch (error) {
    // A verification outage must leave the payment pending, not mark it paid.
    return {
      status: 'pending' as const,
      reference,
      order,
      advertisementId: order.advertisement_id,
      message: error instanceof Error ? error.message : 'Could not verify the payment yet.',
    };
  }

  if (transaction.status !== 'success') {
    const next: PaymentStatus =
      transaction.status === 'abandoned'
        ? 'abandoned'
        : transaction.status === 'failed'
          ? 'failed'
          : 'pending';
    if (next !== 'pending') {
      await markPaymentStatus(reference, next, {
        reason: `Paystack reports the transaction as ${transaction.status}.`,
        payload: JSON.stringify(transaction),
      });
      await run(
        `UPDATE advertisement_orders SET status = ?, updated_at = ?
          WHERE id = ? AND status = 'pending'`,
        [next, isoNow(), order.id],
      );
    }
    return {
      status: next,
      reference,
      order,
      advertisementId: order.advertisement_id,
      message: `Payment is ${transaction.status}.`,
    };
  }

  const expectedOrderId = metadataOrderId(transaction.metadata);
  const mismatch =
    transaction.reference !== reference
      ? 'The payment reference does not match this order.'
      : Number(transaction.amount) !== Number(order.amount_kobo)
        ? 'The amount paid does not match the selected package.'
        : String(transaction.currency || '').toUpperCase() !== String(order.currency).toUpperCase()
          ? 'The payment currency does not match this order.'
          : expectedOrderId && expectedOrderId !== order.id
            ? 'The payment metadata does not belong to this order.'
            : '';

  if (mismatch) {
    await markPaymentStatus(reference, 'failed', {
      reason: mismatch,
      payload: JSON.stringify(transaction),
    });
    await run(
      `UPDATE advertisement_orders SET status = 'failed', updated_at = ?
        WHERE id = ? AND status = 'pending'`,
      [isoNow(), order.id],
    );
    await createNotification(order.owner_id, {
      title: 'Payment could not be verified',
      body: mismatch,
      kind: 'billing',
    }).catch(() => undefined);
    return {
      status: 'failed' as const,
      reference,
      order,
      advertisementId: order.advertisement_id,
      message: mismatch,
    };
  }

  const now = isoNow();
  const payload = JSON.stringify(transaction);
  // Only one concurrent callback/webhook may claim this payment. Both then
  // converge on the same order and the single queue row.
  const claimed = await run(
    `UPDATE advertisement_payments
        SET status = 'successful', verified_at = ?, payload = ?, failure_reason = '',
            provider_transaction_id = COALESCE(?, provider_transaction_id),
            channel = COALESCE(?, channel), updated_at = ?
      WHERE reference = ? AND status != 'successful'`,
    [
      now,
      payload,
      transaction.id ? String(transaction.id) : null,
      transaction.channel || null,
      now,
      reference,
    ],
  );

  await run(
    `UPDATE advertisement_orders
        SET status = 'successful', paid_at = COALESCE(paid_at, ?), verified_at = ?,
            reference = ?, updated_at = ?
      WHERE id = ? AND status != 'successful'`,
    [now, now, reference, now, order.id],
  );
  const window = await ensureCampaignWindow(order, now);
  await ensureQueued(order.advertisement_id, order.owner_id, now);

  // Delivery starts now: the first 100-recipient batch is submitted inside
  // this request, and the worker arranges its own successor 60 seconds later.
  // A failure here never affects the payment — the queue is already durable.
  await runBatchWorker({ timeBudgetMs: 20_000 }).catch(() => undefined);
  scheduleNextWorkerRun();

  const duplicate = Boolean(order.paid_at) && order.reference !== reference;
  if (claimed.rowsAffected > 0) {
    await createNotification(order.owner_id, {
      title: duplicate ? 'A second payment was received' : 'Payment confirmed',
      body: duplicate
        ? `Paystack confirmed a second payment for "${order.package_name}". Your campaign is already paid for; no duplicate campaign was created. Quick Ads will review the extra payment.`
        : `Your ${order.package_name} payment was verified. The advertisement is now queued for SMS distribution.`,
      kind: 'billing',
    }).catch(() => undefined);
  }

  return {
    status: 'successful' as const,
    reference,
    order: {
      ...order,
      status: 'successful' as PaymentStatus,
      reference,
      paid_at: order.paid_at || now,
      verified_at: now,
      duration_days: window.durationDays,
      starts_at: window.startsAt,
      ends_at: window.endsAt,
      campaign_status: 'active',
    },
    advertisementId: order.advertisement_id,
    duplicate,
    alreadyProcessed: false,
  };
}

/** Webhook entry point. Verification always happens independently. */
export async function processPaystackEvent(event: unknown) {
  const name = String((event as { event?: unknown })?.event || '');
  const data = (event as { data?: Record<string, unknown> })?.data || {};
  const reference = typeof data.reference === 'string' ? data.reference : '';
  if (!reference) return { handled: false, reason: 'missing_reference' };

  if (name === 'charge.success') {
    return { handled: true, result: await verifyPayment(reference) };
  }
  if (name === 'charge.failed') {
    await markPaymentStatus(reference, 'failed', {
      reason: 'Paystack reported the charge as failed.',
      payload: JSON.stringify(data),
    });
    return { handled: true, result: { status: 'failed', reference } };
  }
  return { handled: false, reason: 'ignored_event' };
}

/** Marks an unpaid order abandoned when the advertiser cancels the campaign. */
export async function abandonOrder(advertisementId: string) {
  const now = isoNow();
  const order = await getOrderByAd(advertisementId);
  if (order && order.status !== 'successful') {
    await run(
      `UPDATE advertisement_orders SET status = 'abandoned', updated_at = ?
        WHERE id = ? AND status != 'successful'`,
      [now, order.id],
    );
    await run(
      `UPDATE advertisement_payments SET status = 'abandoned', updated_at = ?
        WHERE order_id = ? AND status = 'pending'`,
      [now, order.id],
    );
  }
}

export function serializeOrder(row: OrderRow | null) {
  if (!row) return null;
  return {
    packageCode: row.package_code,
    packageName: row.package_name,
    amountKobo: Number(row.amount_kobo),
    currency: row.currency,
    targetReach: Number(row.target_reach),
    durationDays: Number(row.duration_days) || 0,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    campaignStatus: row.campaign_status,
    status: row.status,
    reference: row.reference || '',
    paidAt: row.paid_at,
    verifiedAt: row.verified_at,
  };
}
