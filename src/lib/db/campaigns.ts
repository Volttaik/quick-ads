import 'server-only';

import { ApiError } from '@/lib/api';
import type { Transaction } from '@libsql/client';
import {
  all,
  isoNow,
  newId,
  one,
  run,
  transaction,
} from '@/lib/db/client';
import { getAnyAdRow } from '@/lib/db/ads';
import {
  eligibleGroups,
  eligibleRecipients,
  groupFromDatabase,
  recipientFromDatabase,
  type GroupRow,
  type RecipientRow,
} from '@/lib/db/contacts';
import { createNotification } from '@/lib/db/notifications';
import { sendCampaignEmail } from '@/lib/email/resend';
import { signedDownloadUrl } from '@/lib/storage/r2';
import type {
  Campaign,
  CampaignDestination,
  CampaignStatus,
  DestinationStatus,
} from '@/lib/types';

type CampaignRow = {
  id: string;
  advertisement_id: string;
  owner_id: string;
  status: CampaignStatus;
  total_destinations: number;
  pending_count: number;
  processing_count: number;
  sent_count: number;
  delivered_count: number;
  failed_count: number;
  skipped_count: number;
  last_error: string;
  advertisement_snapshot: string;
  include_contact_card: number;
  created_at: string;
  started_at: string | null;
  paused_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  updated_at: string;
  ad_title?: string;
};

type DestinationRow = {
  id: string;
  campaign_id: string;
  destination_type: 'recipient' | 'group' | 'status';
  recipient_id: string | null;
  group_id: string | null;
  destination_label: string;
  destination_address: string;
  status: DestinationStatus;
  attempts: number;
  wa_message_id: string | null;
  last_error: string;
  permanent_failure: number;
  last_attempt_at: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
};

function destinationFromRow(row: DestinationRow): CampaignDestination {
  return {
    id: row.id,
    type: row.destination_type,
    label: row.destination_label,
    status: row.status,
    attempts: Number(row.attempts) || 0,
    error: row.last_error,
    sentAt: row.sent_at,
    deliveredAt: row.delivered_at,
  };
}

function campaignFromRow(row: CampaignRow, destinations?: DestinationRow[]): Campaign {
  return {
    id: row.id,
    adId: row.advertisement_id,
    adTitle: row.ad_title,
    status: row.status,
    total: Number(row.total_destinations) || 0,
    pending: Number(row.pending_count) || 0,
    processing: Number(row.processing_count) || 0,
    sent: Number(row.sent_count) || 0,
    delivered: Number(row.delivered_count) || 0,
    failed: Number(row.failed_count) || 0,
    skipped: Number(row.skipped_count) || 0,
    lastError: row.last_error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
    destinations: destinations?.map(destinationFromRow),
  };
}

async function getCampaignRow(ownerId: string, id: string) {
  return one<CampaignRow>(
    `SELECT c.*, a.title AS ad_title FROM campaigns c
     JOIN advertisements a ON a.id = c.advertisement_id
     WHERE c.id = ? AND c.owner_id = ?`,
    [id, ownerId],
  );
}

async function destinationsFor(campaignId: string) {
  return all<DestinationRow>(
    'SELECT * FROM campaign_destinations WHERE campaign_id = ? ORDER BY created_at ASC',
    [campaignId],
  );
}

export async function listCampaigns(ownerId: string, limit = 50, withDestinations = false) {
  const rows = await all<CampaignRow>(
    `SELECT c.*, a.title AS ad_title FROM campaigns c
     JOIN advertisements a ON a.id = c.advertisement_id
     WHERE c.owner_id = ? ORDER BY c.created_at DESC LIMIT ?`,
    [ownerId, Math.min(Math.max(limit, 1), 100)],
  );
  if (!withDestinations || rows.length === 0) return rows.map((row) => campaignFromRow(row));

  const placeholders = rows.map(() => '?').join(',');
  const destinations = await all<DestinationRow>(
    `SELECT * FROM campaign_destinations WHERE campaign_id IN (${placeholders}) ORDER BY created_at ASC`,
    rows.map((row) => row.id),
  );
  const grouped = new Map<string, DestinationRow[]>();
  for (const destination of destinations) {
    const list = grouped.get(destination.campaign_id) || [];
    list.push(destination);
    grouped.set(destination.campaign_id, list);
  }
  return rows.map((row) => campaignFromRow(row, grouped.get(row.id) || []));
}

export async function listCampaignsForAd(ownerId: string, adId: string) {
  const rows = await all<CampaignRow>(
    `SELECT c.*, a.title AS ad_title FROM campaigns c
     JOIN advertisements a ON a.id = c.advertisement_id
     WHERE c.owner_id = ? AND c.advertisement_id = ? ORDER BY c.created_at DESC LIMIT 50`,
    [ownerId, adId],
  );
  return rows.map((row) => campaignFromRow(row));
}

export async function getCampaign(ownerId: string, id: string) {
  const row = await getCampaignRow(ownerId, id);
  if (!row) throw new ApiError(404, 'Campaign not found.');
  return campaignFromRow(row, await destinationsFor(id));
}

export async function createCampaign(
  ownerId: string,
  input: {
    adId: string;
    recipientIds?: string[];
    groupIds?: string[];
    includeStatus?: boolean;
    includeContactCard?: boolean;
  },
) {
  const ad = await getAnyAdRow(input.adId);
  if (!ad || ad.owner_id !== ownerId) throw new ApiError(404, 'Advertisement not found.');
  if (ad.status !== 'active') throw new ApiError(409, 'Publish the advertisement before creating a campaign.');

  const recipientIds = [...new Set(input.recipientIds || [])];
  const groupIds = [...new Set(input.groupIds || [])];
  const [recipients, groups] = await Promise.all([
    eligibleRecipients(ownerId, recipientIds),
    eligibleGroups(ownerId, groupIds),
  ]);

  if (recipients.length !== recipientIds.length) {
    throw new ApiError(422, 'Every selected recipient must have explicitly opted in to advertising messages.');
  }
  if (groups.length !== groupIds.length) {
    throw new ApiError(422, 'Every selected group must be joined, approved and allow promotional messages.');
  }
  const total = recipients.length + groups.length + (input.includeStatus ? 1 : 0);
  if (total === 0) throw new ApiError(422, 'Select at least one consented recipient, approved group or WhatsApp Status.');

  const snapshot = JSON.stringify({
    title: ad.title,
    description: ad.description,
    category: ad.category,
    price: ad.price,
    cta: ad.cta,
    mediaKey: ad.media_key,
    mediaType: ad.media_type,
    mimeType: ad.mime_type,
    advertiserName: ad.advertiser_name,
    contactPhone: ad.contact_phone,
    whatsappNumber: ad.whatsapp_number,
    websiteUrl: ad.website_url,
    groupInviteUrl: ad.group_invite_url,
  });

  const campaignId = newId();
  const now = isoNow();
  await transaction(async (tx) => {
    await tx.execute({
      sql: `INSERT INTO campaigns
        (id, advertisement_id, owner_id, status, total_destinations, pending_count,
         advertisement_snapshot, include_contact_card, created_at, updated_at)
        VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?)`,
      args: [
        campaignId,
        input.adId,
        ownerId,
        total,
        total,
        snapshot,
        input.includeContactCard === false ? 0 : 1,
        now,
        now,
      ],
    });

    for (const recipient of recipients) {
      await tx.execute({
        sql: `INSERT INTO campaign_destinations
          (id, campaign_id, destination_type, recipient_id, destination_label, destination_address,
           status, created_at, updated_at)
          VALUES (?, ?, 'recipient', ?, ?, ?, 'pending', ?, ?)`,
        args: [
          newId(),
          campaignId,
          recipient.id,
          recipient.name,
          recipient.whatsapp_id || recipient.phone,
          now,
          now,
        ],
      });
    }
    for (const group of groups) {
      await tx.execute({
        sql: `INSERT INTO campaign_destinations
          (id, campaign_id, destination_type, group_id, destination_label, destination_address,
           status, created_at, updated_at)
          VALUES (?, ?, 'group', ?, ?, ?, 'pending', ?, ?)`,
        args: [
          newId(),
          campaignId,
          group.id,
          group.name,
          group.whatsapp_group_id || group.invite_url,
          now,
          now,
        ],
      });
    }
    if (input.includeStatus) {
      await tx.execute({
        sql: `INSERT INTO campaign_destinations
          (id, campaign_id, destination_type, destination_label, destination_address,
           status, created_at, updated_at)
          VALUES (?, ?, 'status', 'WhatsApp Status', 'status@broadcast', 'pending', ?, ?)`,
        args: [newId(), campaignId, now, now],
      });
    }
  });

  return getCampaign(ownerId, campaignId);
}

export async function startCampaign(ownerId: string, id: string) {
  const row = await getCampaignRow(ownerId, id);
  if (!row) throw new ApiError(404, 'Campaign not found.');
  if (row.status === 'running') return getCampaign(ownerId, id);
  if (row.status !== 'queued') throw new ApiError(409, `A ${row.status} campaign cannot be started.`);

  const now = isoNow();
  await run(
    "UPDATE campaigns SET status = 'running', started_at = ?, last_error = '', updated_at = ? WHERE id = ? AND owner_id = ?",
    [now, now, id, ownerId],
  );

  const { startServiceCampaign } = await import('@/lib/ad-service/client');
  try {
    await startServiceCampaign(id);
  } catch (error) {
    const counts = await one<{ progressed: number }>(
      `SELECT COUNT(*) AS progressed FROM campaign_destinations
       WHERE campaign_id = ? AND status IN ('sent', 'delivered')`,
      [id],
    );
    const message = error instanceof Error ? error.message : 'The Ad Service is unavailable.';
    if (Number(counts?.progressed) === 0) {
      await run(
        "UPDATE campaigns SET status = 'queued', last_error = ?, updated_at = ? WHERE id = ? AND owner_id = ?",
        [message, isoNow(), id, ownerId],
      );
    } else {
      await run('UPDATE campaigns SET last_error = ?, updated_at = ? WHERE id = ?', [message, isoNow(), id]);
    }
    throw error;
  }
  return getCampaign(ownerId, id);
}

export async function pauseCampaign(ownerId: string, id: string) {
  const row = await getCampaignRow(ownerId, id);
  if (!row) throw new ApiError(404, 'Campaign not found.');
  if (row.status !== 'running') throw new ApiError(409, 'Only a running campaign can be paused.');

  const { controlServiceCampaign } = await import('@/lib/ad-service/client');
  try {
    await controlServiceCampaign(id, 'pause');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The Ad Service is unavailable.';
    await run('UPDATE campaigns SET last_error = ?, updated_at = ? WHERE id = ?', [message, isoNow(), id]);
    throw error;
  }
  await run(
    "UPDATE campaigns SET status = 'paused', paused_at = ?, last_error = '', updated_at = ? WHERE id = ? AND owner_id = ?",
    [isoNow(), isoNow(), id, ownerId],
  );
  return getCampaign(ownerId, id);
}

export async function resumeCampaign(ownerId: string, id: string) {
  const row = await getCampaignRow(ownerId, id);
  if (!row) throw new ApiError(404, 'Campaign not found.');
  if (row.status !== 'paused') throw new ApiError(409, 'Only a paused campaign can be resumed.');

  const { controlServiceCampaign } = await import('@/lib/ad-service/client');
  try {
    await controlServiceCampaign(id, 'resume');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The Ad Service is unavailable.';
    await run('UPDATE campaigns SET last_error = ?, updated_at = ? WHERE id = ?', [message, isoNow(), id]);
    throw error;
  }
  await run(
    "UPDATE campaigns SET status = 'running', paused_at = NULL, last_error = '', updated_at = ? WHERE id = ? AND owner_id = ?",
    [isoNow(), id, ownerId],
  );
  return getCampaign(ownerId, id);
}

export async function cancelCampaign(ownerId: string, id: string) {
  const row = await getCampaignRow(ownerId, id);
  if (!row) throw new ApiError(404, 'Campaign not found.');
  if (!['queued', 'running', 'paused'].includes(row.status)) {
    throw new ApiError(409, 'This campaign has already ended.');
  }

  const { controlServiceCampaign } = await import('@/lib/ad-service/client');
  let serviceWarning = '';
  try {
    await controlServiceCampaign(id, 'cancel');
  } catch (error) {
    serviceWarning = error instanceof Error ? error.message : 'The Ad Service could not be reached.';
  }

  const now = isoNow();
  await transaction(async (tx) => {
    await tx.execute({
      sql: "UPDATE campaigns SET status = 'cancelled', cancelled_at = ?, last_error = ?, updated_at = ? WHERE id = ? AND owner_id = ?",
      args: [now, serviceWarning, now, id, ownerId],
    });
    await tx.execute({
      sql: `UPDATE campaign_destinations
            SET status = 'skipped', last_error = 'Campaign cancelled', updated_at = ?
            WHERE campaign_id = ? AND status IN ('pending', 'processing')`,
      args: [now, id],
    });
    await recalculateCampaign(tx, id);
  });
  const campaign = await getCampaign(ownerId, id);
  return { campaign, warning: serviceWarning };
}

async function recalculateCampaign(tx: Transaction, campaignId: string) {
  const stats = await tx.execute({
    sql: `SELECT
      COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
      COALESCE(SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END), 0) AS processing,
      COALESCE(SUM(CASE WHEN status IN ('sent', 'delivered') THEN 1 ELSE 0 END), 0) AS sent,
      COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered,
      COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
      COALESCE(SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END), 0) AS skipped
      FROM campaign_destinations WHERE campaign_id = ?`,
    args: [campaignId],
  });
  const row = stats.rows[0] as Record<string, unknown>;
  const pending = Number(row.pending) || 0;
  const processing = Number(row.processing) || 0;
  const campaignResult = await tx.execute({
    sql: 'SELECT status FROM campaigns WHERE id = ?',
    args: [campaignId],
  });
  const campaignStatus = String(campaignResult.rows[0]?.status || '');
  let completedNow = false;
  if (
    ['queued', 'running'].includes(campaignStatus) &&
    pending === 0 &&
    processing === 0
  ) {
    completedNow = true;
    await tx.execute({
      sql: `UPDATE campaigns SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?`,
      args: [isoNow(), isoNow(), campaignId],
    });
  }
  await tx.execute({
    sql: `UPDATE campaigns SET total_destinations = ?, pending_count = ?, processing_count = ?,
          sent_count = ?, delivered_count = ?, failed_count = ?, skipped_count = ?, updated_at = ?
          WHERE id = ?`,
    args: [
      Number(row.total) || 0,
      pending,
      processing,
      Number(row.sent) || 0,
      Number(row.delivered) || 0,
      Number(row.failed) || 0,
      Number(row.skipped) || 0,
      isoNow(),
      campaignId,
    ],
  });
  return completedNow;
}

async function notifyCampaignCompleted(campaignId: string) {
  const row = await one<{ owner_id: string; email: string; title: string; delivered_count: number; failed_count: number }>(
    `SELECT c.owner_id, u.email, a.title, c.delivered_count, c.failed_count
     FROM campaigns c JOIN users u ON u.id = c.owner_id JOIN advertisements a ON a.id = c.advertisement_id
     WHERE c.id = ?`,
    [campaignId],
  );
  if (!row) return;
  await createNotification(row.owner_id, {
    title: 'Campaign completed',
    body: `${row.title}: ${row.delivered_count} delivered, ${row.failed_count} failed.`,
    kind: 'campaign',
  });
  await sendCampaignEmail(row.owner_id, row.email, campaignId, 'completed').catch((error) => {
    console.error('[quick-ads] campaign email failed', error);
  });
}

export async function recordDistributionEvent(input: {
  campaignId: string;
  destinationId: string;
  event: 'processing' | 'sent' | 'delivered' | 'failed' | 'skipped';
  messageId?: string;
  error?: string;
  permanent?: boolean;
  attempts?: number;
}) {
  let completedNow = false;
  await transaction(async (tx) => {
    const destinationResult = await tx.execute({
      sql: `SELECT cd.*, c.status AS campaign_status, c.owner_id
            FROM campaign_destinations cd JOIN campaigns c ON c.id = cd.campaign_id
            WHERE cd.id = ? AND cd.campaign_id = ?`,
      args: [input.destinationId, input.campaignId],
    });
    const destination = destinationResult.rows[0] as unknown as
      | (DestinationRow & { campaign_status: CampaignStatus; owner_id: string })
      | undefined;
    if (!destination) throw new ApiError(404, 'Campaign destination not found.');
    if (['cancelled'].includes(destination.campaign_status) && !['sent', 'delivered'].includes(input.event)) {
      return;
    }

    const now = isoNow();
    const attempts = Math.max(Number(input.attempts) || 0, Number(destination.attempts) || 0);
    let changed = true;

    if (input.event === 'processing') {
      if (destination.status === 'pending' || destination.status === 'failed') {
        await tx.execute({
          sql: `UPDATE campaign_destinations SET status = 'processing', attempts = ?,
                last_attempt_at = ?, updated_at = ? WHERE id = ?`,
          args: [attempts, now, now, input.destinationId],
        });
      } else {
        changed = false;
      }
    } else if (input.event === 'sent') {
      if (destination.status === 'delivered' || destination.status === 'skipped') {
        changed = false;
      } else {
        await tx.execute({
          sql: `UPDATE campaign_destinations SET status = 'sent', attempts = ?, wa_message_id = ?,
                last_error = '', sent_at = COALESCE(sent_at, ?), last_attempt_at = ?, updated_at = ?
                WHERE id = ?`,
          args: [attempts, input.messageId || destination.wa_message_id, now, now, now, input.destinationId],
        });
      }
    } else if (input.event === 'delivered') {
      if (destination.status !== 'sent' && destination.status !== 'delivered') {
        changed = false;
      } else if (destination.status === 'delivered') {
        changed = false;
      } else {
        await tx.execute({
          sql: `UPDATE campaign_destinations SET status = 'delivered', wa_message_id = COALESCE(?, wa_message_id),
                delivered_at = ?, last_error = '', updated_at = ? WHERE id = ?`,
          args: [input.messageId || null, now, now, input.destinationId],
        });
        if (destination.recipient_id) {
          await tx.execute({
            sql: 'UPDATE recipients SET last_interaction_at = ? WHERE id = ?',
            args: [now, destination.recipient_id],
          });
        }
      }
    } else if (input.event === 'failed') {
      if (destination.status === 'delivered' || destination.status === 'skipped') {
        changed = false;
      } else {
        await tx.execute({
          sql: `UPDATE campaign_destinations SET status = 'failed', attempts = ?,
                last_error = ?, permanent_failure = ?, last_attempt_at = ?, updated_at = ? WHERE id = ?`,
          args: [
            attempts,
            input.error || 'Distribution failed',
            input.permanent ? 1 : 0,
            now,
            now,
            input.destinationId,
          ],
        });
      }
    } else {
      if (destination.status === 'delivered') {
        changed = false;
      } else {
        await tx.execute({
          sql: `UPDATE campaign_destinations SET status = 'skipped', last_error = ?, updated_at = ? WHERE id = ?`,
          args: [input.error || 'Skipped', now, input.destinationId],
        });
      }
    }

    if (changed) {
      await tx.execute({
        sql: `INSERT INTO distribution_logs (id, campaign_id, destination_id, level, event, message, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [
          newId(),
          input.campaignId,
          input.destinationId,
          input.event === 'failed' ? 'error' : input.event === 'skipped' ? 'warning' : 'info',
          input.event,
          input.error || input.messageId || '',
          now,
        ],
      });
    }
    completedNow = await recalculateCampaign(tx, input.campaignId);
  });

  if (completedNow) await notifyCampaignCompleted(input.campaignId);
}

export async function campaignForService(id: string) {
  const row = await one<CampaignRow>(
    `SELECT c.*, a.title AS ad_title FROM campaigns c JOIN advertisements a ON a.id = c.advertisement_id
     WHERE c.id = ?`,
    [id],
  );
  if (!row) throw new ApiError(404, 'Campaign not found.');
  if (row.status === 'completed' || row.status === 'cancelled') {
    return { campaign: campaignFromRow(row), hasWork: false, ad: null as null, recipients: [] as unknown[], destinations: [] as unknown[] };
  }

  const stale = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  await run(
    `UPDATE campaign_destinations SET status = 'pending', updated_at = ?
     WHERE campaign_id = ? AND status = 'processing' AND (last_attempt_at IS NULL OR last_attempt_at < ?)`,
    [isoNow(), id, stale],
  );
  const destinations = await destinationsFor(id);
  const snapshot = JSON.parse(row.advertisement_snapshot || '{}') as Record<string, unknown>;
  const mediaKey = typeof snapshot.mediaKey === 'string' ? snapshot.mediaKey : null;
  const ad = {
    id: row.advertisement_id,
    title: String(snapshot.title || row.ad_title || 'Advertisement'),
    description: String(snapshot.description || ''),
    category: String(snapshot.category || ''),
    price: Number(snapshot.price) || 0,
    cta: String(snapshot.cta || 'Chat on WhatsApp'),
    mediaUrl: mediaKey ? await signedDownloadUrl(mediaKey) : null,
    mediaType: snapshot.mediaType === 'video' ? 'video' : snapshot.mediaType === 'image' ? 'image' : null,
    mimeType: typeof snapshot.mimeType === 'string' ? snapshot.mimeType : null,
    advertiserName: String(snapshot.advertiserName || ''),
    contactPhone: String(snapshot.contactPhone || ''),
    whatsappNumber: String(snapshot.whatsappNumber || ''),
    websiteUrl: String(snapshot.websiteUrl || ''),
    groupInviteUrl: String(snapshot.groupInviteUrl || ''),
    includeContactCard: Boolean(row.include_contact_card),
  };

  const workDestinations = destinations.filter(
    (destination) =>
      destination.status === 'pending' ||
      destination.status === 'processing' ||
      (destination.status === 'failed' && !destination.permanent_failure && destination.attempts < 4),
  );

  const recipientIds = [...new Set(destinations.map((d) => d.recipient_id).filter(Boolean))] as string[];
  const groupIds = [...new Set(destinations.map((d) => d.group_id).filter(Boolean))] as string[];
  const [recipientRows, groupRows] = await Promise.all([
    recipientIds.length
      ? all<RecipientRow>(
          `SELECT * FROM recipients WHERE id IN (${recipientIds.map(() => '?').join(',')})`,
          recipientIds,
        )
      : Promise.resolve([]),
    groupIds.length
      ? all<GroupRow>(
          `SELECT * FROM whatsapp_groups WHERE id IN (${groupIds.map(() => '?').join(',')})`,
          groupIds,
        )
      : Promise.resolve([]),
  ]);
  const recipientMap = new Map(recipientRows.map((recipient) => [String(recipient.id), recipientFromDatabase(recipient)]));
  const groupMap = new Map(groupRows.map((group) => [String(group.id), groupFromDatabase(group)]));

  return {
    campaign: campaignFromRow(row, destinations),
    hasWork: workDestinations.length > 0,
    ad,
    recipients: [...recipientMap.values()],
    destinations: workDestinations.map((destination) => ({
      id: destination.id,
      type: destination.destination_type,
      label: destination.destination_label,
      address: destination.destination_address,
      attempts: Number(destination.attempts) || 0,
      recipient: destination.recipient_id ? recipientMap.get(destination.recipient_id) || null : null,
      group: destination.group_id ? groupMap.get(destination.group_id) || null : null,
    })),
  };
}

export async function runnableCampaignIds() {
  const rows = await all<{ id: string }>(
    "SELECT id FROM campaigns WHERE status = 'running' ORDER BY created_at ASC",
  );
  return rows.map((row) => row.id);
}
