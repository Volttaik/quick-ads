import 'server-only';

import { ApiError } from '@/lib/api';
import { all, isoNow, newId, one, run } from '@/lib/db/client';
import { syncGroupParticipants, syncParticipantConsent } from '@/lib/db/participants';
import { getWhatsAppSettings } from '@/lib/db/whatsapp-settings';

export type AudienceStatus = 'pending' | 'subscribed' | 'unsubscribed';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export type AudienceRow = {
  id: string;
  phone: string;
  whatsapp_id: string;
  display_name: string;
  consent_source: string;
  consent_status: AudienceStatus;
  approval_status: ApprovalStatus;
  approved_at: string | null;
  subscribed_at: string | null;
  unsubscribed_at: string | null;
  first_interacted_at: string | null;
  consent_at: string | null;
  subscription_status: 'active' | 'stopped' | 'pending';
  last_interaction_at: string | null;
  last_advertisement_id: string | null;
  last_advertisement_at: string | null;
  welcome_sent_at: string | null;
  profile_picture_url: string;
  profile_synced_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AudienceGroupRow = {
  id: string;
  whatsapp_group_id: string;
  name: string;
  member_count: number | null;
  status: 'joined' | 'left' | 'restricted' | 'invalid';
  approval_status: ApprovalStatus;
  authorized: number;
  allows_promotions: number;
  last_seen_at: string | null;
  joined_at: string | null;
  metadata: string;
  last_posted_at: string | null;
  last_synced_at: string | null;
  sync_error: string;
  created_at: string;
  updated_at: string;
};

export function normalizeAudiencePhone(value: unknown) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.replace(/^00/, '');
}

export function serializeAudience(row: AudienceRow) {
  return {
    id: row.id,
    phone: row.phone,
    whatsappId: row.whatsapp_id || '',
    displayName: row.display_name || '',
    profilePictureUrl: row.profile_picture_url || '',
    profileSyncedAt: row.profile_synced_at,
    consentStatus: row.consent_status,
    approvalStatus: row.approval_status,
    approvedAt: row.approved_at,
    consentSource: row.consent_source,
    subscribedAt: row.subscribed_at,
    unsubscribedAt: row.unsubscribed_at,
    firstInteractedAt: row.first_interacted_at,
    consentAt: row.consent_at,
    subscriptionStatus: row.subscription_status,
    lastInteractionAt: row.last_interaction_at,
    lastAdvertisementId: row.last_advertisement_id || '',
    lastAdvertisementAt: row.last_advertisement_at,
    welcomeSentAt: row.welcome_sent_at,
  };
}

function parseGroupMetadata(raw: string) {
  try {
    const parsed = JSON.parse(raw || '{}') as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function serializeGroup(row: AudienceGroupRow) {
  return {
    id: row.id,
    whatsappGroupId: row.whatsapp_group_id,
    name: row.name || '',
    memberCount: row.member_count === null ? null : Number(row.member_count),
    status: row.status,
    approvalStatus: row.approval_status,
    authorized: Boolean(row.authorized),
    allowsPromotions: Boolean(row.allows_promotions),
    lastSeenAt: row.last_seen_at,
    joinedAt: row.joined_at,
    lastPostedAt: row.last_posted_at,
    lastSyncedAt: row.last_synced_at || null,
    syncStatus: row.sync_error ? 'error' : row.last_synced_at ? 'synced' : 'pending',
    syncError: row.sync_error || '',
    metadata: parseGroupMetadata(row.metadata),
  };
}

function assertPhone(value: unknown) {
  const phone = normalizeAudiencePhone(value);
  if (!/^[1-9]\d{7,14}$/.test(phone)) {
    throw new ApiError(422, 'A valid international phone number is required.');
  }
  return phone;
}

/**
 * Records an explicit opt-in. Called only for inbound messages or an opt-in
 * link — never for group membership.
 */
export async function optInAudience(input: {
  phone: string;
  whatsappId?: string;
  displayName?: string;
  source?: string;
}) {
  const phone = assertPhone(input.phone);
  const whatsappId = String(input.whatsappId || '').slice(0, 120);
  const displayName = String(input.displayName || '').slice(0, 120);
  const source = String(input.source || 'inbound_message').slice(0, 60);
  const now = isoNow();
  const settings = await getWhatsAppSettings();

  const existing = await one<AudienceRow>('SELECT * FROM whatsapp_audience WHERE phone = ?', [phone]);
  if (existing) {
    // An existing approval is never revoked by a new inbound message. A
    // rejected or pending request becomes approved only when Auto Approve is
    // on; otherwise it stays in the pending queue for the owner.
    const nextApproval: ApprovalStatus =
      existing.approval_status === 'approved' || settings.autoApprove ? 'approved' : 'pending';
    const approvedAt = nextApproval === 'approved' ? existing.approved_at || now : existing.approved_at;
    await run(
      `UPDATE whatsapp_audience SET
        whatsapp_id = CASE WHEN ? = '' THEN whatsapp_id ELSE ? END,
        display_name = CASE WHEN ? = '' THEN display_name ELSE ? END,
        consent_status = 'subscribed',
        approval_status = ?,
        approved_at = ?,
        consent_source = ?,
        subscribed_at = COALESCE(subscribed_at, ?),
        first_interacted_at = COALESCE(first_interacted_at, ?),
        consent_at = CASE WHEN consent_status = 'unsubscribed' THEN ? ELSE COALESCE(consent_at, ?) END,
        subscription_status = 'active',
        unsubscribed_at = NULL,
        last_interaction_at = ?,
        updated_at = ?
      WHERE id = ?`,
      [
        whatsappId,
        whatsappId,
        displayName,
        displayName,
        nextApproval,
        approvedAt,
        source,
        now,
        now,
        now,
        now,
        now,
        now,
        existing.id,
      ],
    );
    const updated = await one<AudienceRow>('SELECT * FROM whatsapp_audience WHERE id = ?', [existing.id]);
    // Mirror the explicit opt-in into the group participant directory. Group
    // membership is never consent; this only reflects the intent the person
    // expressed directly to the bot.
    await syncParticipantConsent({
      phone,
      consent: 'subscribed',
      source,
      whatsappId,
      displayName: displayName || existing.display_name,
    }).catch(() => undefined);
    return {
      recipient: serializeAudience(updated || existing),
      alreadySubscribed: existing.consent_status === 'subscribed',
      welcomeNeeded: !existing.welcome_sent_at,
      approvalStatus: nextApproval,
      autoApproved: settings.autoApprove && nextApproval === 'approved',
    };
  }

  const approvalStatus: ApprovalStatus = settings.autoApprove ? 'approved' : 'pending';
  const approvedAt = approvalStatus === 'approved' ? now : null;
  const id = newId();
  await run(
    `INSERT INTO whatsapp_audience
      (id, phone, whatsapp_id, display_name, consent_source, consent_status,
       approval_status, approved_at, subscribed_at, first_interacted_at, consent_at,
       subscription_status, last_interaction_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'subscribed', ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
    [
      id,
      phone,
      whatsappId,
      displayName,
      source,
      approvalStatus,
      approvedAt,
      now,
      now,
      now,
      now,
      now,
      now,
    ],
  );
  const inserted = await one<AudienceRow>('SELECT * FROM whatsapp_audience WHERE id = ?', [id]);
  await syncParticipantConsent({
    phone,
    consent: 'subscribed',
    source,
    whatsappId,
    displayName,
  }).catch(() => undefined);
  return {
    recipient: serializeAudience(inserted!),
    alreadySubscribed: false,
    welcomeNeeded: true,
    approvalStatus,
    autoApproved: approvalStatus === 'approved',
  };
}

/**
 * Caches the WhatsApp profile metadata the bot is permitted to read. A profile
 * that WhatsApp does not expose is cached as empty with a sync timestamp, so
 * the bot does not hammer the API on every batch. This never creates consent.
 */
export async function updateAudienceProfile(input: {
  phone: string;
  displayName?: string;
  profilePictureUrl?: string;
}) {
  const phone = normalizeAudiencePhone(input.phone);
  if (!/^[1-9]\d{7,14}$/.test(phone)) throw new ApiError(422, 'A valid phone number is required.');
  const existing = await one<AudienceRow>('SELECT * FROM whatsapp_audience WHERE phone = ?', [phone]);
  if (!existing) return { updated: false, recipient: null };
  const now = isoNow();
  const displayName = String(input.displayName || '').trim().slice(0, 120);
  const picture = String(input.profilePictureUrl || '').trim().slice(0, 1000);
  await run(
    `UPDATE whatsapp_audience
        SET display_name = CASE WHEN ? = '' THEN display_name ELSE ? END,
            profile_picture_url = ?, profile_synced_at = ?, updated_at = ?
      WHERE id = ?`,
    [displayName, displayName, picture, now, now, existing.id],
  );
  const updated = await one<AudienceRow>('SELECT * FROM whatsapp_audience WHERE id = ?', [existing.id]);
  return { updated: true, recipient: serializeAudience(updated || existing) };
}

export async function touchAudienceInteraction(phone: string) {
  const normalized = normalizeAudiencePhone(phone);
  if (!normalized) return;
  await run('UPDATE whatsapp_audience SET last_interaction_at = ?, updated_at = ? WHERE phone = ?', [
    isoNow(),
    isoNow(),
    normalized,
  ]);
}

/** "STOP" and equivalent replies always win over an earlier subscription. */
export async function optOutAudience(phone: string, source = 'whatsapp_message') {
  const normalized = assertPhone(phone);
  const now = isoNow();
  const existing = await one<AudienceRow>('SELECT * FROM whatsapp_audience WHERE phone = ?', [normalized]);
  if (!existing) {
    // Keep an explicit record of the request so a later re-sync cannot
    // accidentally re-subscribe the number without a new inbound message.
    const id = newId();
    await run(
      `INSERT INTO whatsapp_audience
        (id, phone, consent_source, consent_status, unsubscribed_at, first_interacted_at,
         subscription_status, last_interaction_at, created_at, updated_at)
       VALUES (?, ?, ?, 'unsubscribed', ?, ?, 'stopped', ?, ?, ?)`,
      [id, normalized, source, now, now, now, now, now],
    );
    await syncParticipantConsent({ phone: normalized, consent: 'unsubscribed', source }).catch(
      () => undefined,
    );
    return { unsubscribed: true, recipient: null };
  }
  await run(
    `UPDATE whatsapp_audience SET consent_status = 'unsubscribed', consent_source = ?,
            subscription_status = 'stopped', unsubscribed_at = ?, last_interaction_at = ?, updated_at = ?
      WHERE id = ?`,
    [source, now, now, now, existing.id],
  );
  await syncParticipantConsent({ phone: normalized, consent: 'unsubscribed', source }).catch(
    () => undefined,
  );
  return { unsubscribed: true, recipient: serializeAudience(existing) };
}

/** Returns false when a welcome message was already recorded for the number. */
export async function markWelcomeSent(phone: string) {
  const normalized = normalizeAudiencePhone(phone);
  if (!normalized) return false;
  const now = isoNow();
  const result = await run(
    `UPDATE whatsapp_audience SET welcome_sent_at = ?, updated_at = ?
      WHERE phone = ? AND consent_status = 'subscribed' AND welcome_sent_at IS NULL`,
    [now, now, normalized],
  );
  return result.rowsAffected > 0;
}

export async function listSubscribedAudience(limit = 1000) {
  const rows = await all<AudienceRow>(
    `SELECT * FROM whatsapp_audience
      WHERE consent_status = 'subscribed' AND approval_status = 'approved'
      ORDER BY COALESCE(subscribed_at, created_at) ASC
      LIMIT ?`,
    [Math.min(Math.max(Math.trunc(limit) || 1000, 1), 5000)],
  );
  return rows.map(serializeAudience);
}

export async function audienceCounts() {
  const rows = await all<{ consent_status: string; total: number }>(
    'SELECT consent_status, COUNT(*) AS total FROM whatsapp_audience GROUP BY consent_status',
  );
  const approvalRows = await all<{ approval_status: string; total: number }>(
    'SELECT approval_status, COUNT(*) AS total FROM whatsapp_audience GROUP BY approval_status',
  );
  const counts = {
    total: 0,
    subscribed: 0,
    pending: 0,
    unsubscribed: 0,
    approved: 0,
    approvalPending: 0,
    rejected: 0,
  };
  for (const row of rows) {
    const value = Number(row.total) || 0;
    counts.total += value;
    if (row.consent_status === 'subscribed') counts.subscribed = value;
    else if (row.consent_status === 'pending') counts.pending = value;
    else if (row.consent_status === 'unsubscribed') counts.unsubscribed = value;
  }
  for (const row of approvalRows) {
    const value = Number(row.total) || 0;
    if (row.approval_status === 'approved') counts.approved = value;
    else if (row.approval_status === 'pending') counts.approvalPending = value;
    else if (row.approval_status === 'rejected') counts.rejected = value;
  }
  return counts;
}

export async function listAudience(status?: string, approval?: string) {
  const consents = new Set(['pending', 'subscribed', 'unsubscribed']);
  const approvals = new Set(['pending', 'approved', 'rejected']);
  const conditions: string[] = [];
  const args: string[] = [];
  if (consents.has(String(status))) {
    conditions.push('consent_status = ?');
    args.push(String(status));
  }
  if (approvals.has(String(approval))) {
    conditions.push('approval_status = ?');
    args.push(String(approval));
  }
  const rows = await all<AudienceRow>(
    `SELECT * FROM whatsapp_audience${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY created_at DESC LIMIT 1000`,
    args,
  );
  return rows.map(serializeAudience);
}

/** Owner decision on a recipient request. */
export async function approveAudience(phone: string, approve: boolean) {
  const normalized = assertPhone(phone);
  const existing = await one<AudienceRow>('SELECT * FROM whatsapp_audience WHERE phone = ?', [
    normalized,
  ]);
  if (!existing) throw new ApiError(404, 'That recipient has not contacted the service yet.');
  const approvalStatus: ApprovalStatus = approve ? 'approved' : 'rejected';
  const now = isoNow();
  await run(
    `UPDATE whatsapp_audience
        SET approval_status = ?, approved_at = COALESCE(approved_at, ?), updated_at = ?
      WHERE id = ?`,
    [approvalStatus, approve ? now : null, now, existing.id],
  );
  const updated = await one<AudienceRow>('SELECT * FROM whatsapp_audience WHERE id = ?', [existing.id]);
  return { recipient: serializeAudience(updated!), approvalStatus };
}

/**
 * Remembers that a recipient received an advertisement. Used for the
 * "last advertisement sent" audit column, never for consent.
 */
export async function markAudienceAdvertisement(advertisementId: string, addresses: string[]) {
  const phones = [...new Set(addresses.map(normalizeAudiencePhone).filter(Boolean))].slice(0, 500);
  if (!phones.length) return;
  const now = isoNow();
  for (const phone of phones) {
    await run(
      `UPDATE whatsapp_audience
          SET last_advertisement_id = ?, last_advertisement_at = ?, updated_at = ?
        WHERE phone = ?`,
      [advertisementId, now, now, phone],
    );
  }
}

export async function syncGroups(
  groups: Array<{
    whatsappGroupId: string;
    name?: string;
    memberCount?: number | null;
    authorized?: boolean;
    allowsPromotions?: boolean;
    announce?: boolean;
    botIsAdmin?: boolean;
    participants?: Array<{
      id?: string;
      lid?: string;
      phoneNumber?: string;
      name?: string;
      admin?: string;
    }>;
    fingerprint?: string;
  }>,
  options: { autoApprove?: boolean; fullSync?: boolean; removedGroupIds?: string[] } = {},
) {
  const now = isoNow();
  const seen: string[] = [];
  const allGroups = await all<AudienceGroupRow>('SELECT * FROM whatsapp_broadcast_groups');
  for (const group of groups.slice(0, 500)) {
    const jid = String(group.whatsappGroupId || '').trim().slice(0, 120);
    if (!jid || !jid.includes('@g.us')) continue;
    seen.push(jid);
    const name = String(group.name || '').slice(0, 200);
    const memberCount = Number.isFinite(Number(group.memberCount)) ? Math.trunc(Number(group.memberCount)) : null;
    const metadata = JSON.stringify({
      announce: group.announce === true,
      botIsAdmin: group.botIsAdmin === true,
    });
    // A group only counts as participant-synced when this request carried a
    // participant snapshot; an unchanged group is skipped by the bot.
    const syncedAt = Array.isArray(group.participants) ? now : null;
    const fingerprint = String(group.fingerprint || '').slice(0, 200);
    const existing = await one<AudienceGroupRow>(
      'SELECT * FROM whatsapp_broadcast_groups WHERE whatsapp_group_id = ?',
      [jid],
    );
    if (existing) {
      // Authorization is owner-controlled. A rejected group stays rejected.
      // A pending group becomes eligible automatically only when Auto Approve
      // is on and WhatsApp's group permissions actually allow the bot to post.
      let authorized = existing.authorized;
      let approval = existing.approval_status;
      if (group.authorized === true) {
        authorized = 1;
        approval = 'approved';
      } else if (group.authorized === false) {
        // An explicit in-group revoke by a verified admin (or the owner) wins.
        authorized = 0;
        approval = 'rejected';
      } else if (existing.approval_status === 'rejected') {
        authorized = 0;
      } else if (existing.approval_status === 'approved') {
        // A group that was approved before, then left and re-added, becomes
        // usable again while Auto Approve is on. Explicit rejection sets the
        // status to rejected and is handled above, so it stays off.
        authorized =
          existing.status === 'left' && options.autoApprove && group.allowsPromotions === true
            ? 1
            : existing.authorized;
      } else if (options.autoApprove && group.allowsPromotions === true) {
        authorized = 1;
        approval = 'approved';
      }
      const allows =
        group.allowsPromotions === true ? 1 : group.allowsPromotions === false ? 0 : existing.allows_promotions;
      await run(
        `UPDATE whatsapp_broadcast_groups SET name = ?, member_count = ?, status = 'joined',
                authorized = ?, approval_status = ?, allows_promotions = ?, metadata = ?,
                last_synced_at = COALESCE(?, last_synced_at),
                participant_fingerprint = CASE WHEN ? = '' THEN participant_fingerprint ELSE ? END,
                sync_error = '',
                joined_at = COALESCE(joined_at, ?), last_seen_at = ?, updated_at = ?
          WHERE id = ?`,
        [
          name || existing.name,
          memberCount,
          authorized,
          approval,
          allows,
          metadata,
          syncedAt,
          fingerprint,
          fingerprint,
          now,
          now,
          now,
          existing.id,
        ],
      );
    } else {
      const authorized = group.authorized === true || (options.autoApprove && group.allowsPromotions === true);
      await run(
        `INSERT INTO whatsapp_broadcast_groups
          (id, whatsapp_group_id, name, member_count, status, authorized, approval_status,
           allows_promotions, metadata, joined_at, last_seen_at, last_synced_at,
           participant_fingerprint, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'joined', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId(),
          jid,
          name,
          memberCount,
          authorized ? 1 : 0,
          authorized ? 'approved' : 'pending',
          group.allowsPromotions === true ? 1 : 0,
          metadata,
          now,
          now,
          syncedAt,
          fingerprint,
          now,
          now,
        ],
      );
    }
  }

  // Explicitly-reported removals are always safe to apply, including during
  // an incremental sync where the payload contains only changed groups.
  for (const removed of (options.removedGroupIds || []).slice(0, 500)) {
    const groupJid = String(removed || '').trim().slice(0, 120);
    if (!groupJid.includes('@g.us')) continue;
    await run(
      "UPDATE whatsapp_broadcast_groups SET status = 'left', authorized = 0, approval_status = 'rejected', updated_at = ? WHERE whatsapp_group_id = ?",
      [now, groupJid],
    );
  }

  // A full reconciliation may mark absent groups as left. An incremental sync
  // only carries changed groups, so it must never sweep the rest.
  if (options.fullSync === true && groups.length < 500) {
    for (const group of allGroups) {
      if (seen.includes(group.whatsapp_group_id) || group.status === 'left') continue;
      await run(
        "UPDATE whatsapp_broadcast_groups SET status = 'left', authorized = 0, updated_at = ? WHERE id = ?",
        [now, group.id],
      );
    }
  }

  // Participant membership is synchronized only for the groups in this
  // request. The website keeps consent separate, so membership can never turn
  // into private advertising eligibility.
  const participantSync = await syncGroupParticipants(groups, {
    fullSync: options.fullSync === true,
    removedGroupIds: options.removedGroupIds || [],
  });

  return { groups: await listGroups(), participantSync };
}

export async function listGroups(onlyAuthorized = false) {
  const rows = onlyAuthorized
    ? await all<AudienceGroupRow>(
        `SELECT * FROM whatsapp_broadcast_groups
          WHERE status = 'joined' AND authorized = 1 AND approval_status = 'approved'
            AND allows_promotions = 1
          ORDER BY name ASC`,
      )
    : await all<AudienceGroupRow>('SELECT * FROM whatsapp_broadcast_groups ORDER BY name ASC');
  return rows.map(serializeGroup);
}

export async function authorizeGroup(
  whatsappGroupId: string,
  input: { authorized?: boolean; allowsPromotions?: boolean },
) {
  const jid = String(whatsappGroupId || '').trim();
  if (!jid.includes('@g.us')) throw new ApiError(422, 'A valid WhatsApp group id is required.');
  const existing = await one<AudienceGroupRow>(
    'SELECT * FROM whatsapp_broadcast_groups WHERE whatsapp_group_id = ?',
    [jid],
  );
  if (!existing) throw new ApiError(404, 'That group has not been discovered by the service yet.');
  const authorized = input.authorized === undefined ? existing.authorized : input.authorized ? 1 : 0;
  const allows = input.allowsPromotions === undefined ? existing.allows_promotions : input.allowsPromotions ? 1 : 0;
  const approval = input.authorized === undefined ? existing.approval_status : authorized ? 'approved' : 'rejected';
  await run(
    `UPDATE whatsapp_broadcast_groups
        SET authorized = ?, approval_status = ?, allows_promotions = ?, updated_at = ?
      WHERE id = ?`,
    [authorized, approval, allows, isoNow(), existing.id],
  );
  const updated = await one<AudienceGroupRow>('SELECT * FROM whatsapp_broadcast_groups WHERE id = ?', [existing.id]);
  return serializeGroup(updated!);
}
