import 'server-only';

import { ApiError } from '@/lib/api';
import { all, isoNow, newId, one, run } from '@/lib/db/client';

export type AudienceStatus = 'pending' | 'subscribed' | 'unsubscribed';

export type AudienceRow = {
  id: string;
  phone: string;
  whatsapp_id: string;
  display_name: string;
  consent_source: string;
  consent_status: AudienceStatus;
  subscribed_at: string | null;
  unsubscribed_at: string | null;
  last_interaction_at: string | null;
  last_advertisement_id: string | null;
  welcome_sent_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AudienceGroupRow = {
  id: string;
  whatsapp_group_id: string;
  name: string;
  member_count: number | null;
  status: 'joined' | 'left' | 'restricted' | 'invalid';
  authorized: number;
  allows_promotions: number;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
};

export function normalizeAudiencePhone(value: unknown) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.replace(/^00/, '');
}

export function serializeAudience(row: AudienceRow) {
  return {
    phone: row.phone,
    whatsappId: row.whatsapp_id || '',
    displayName: row.display_name || '',
    consentStatus: row.consent_status,
    consentSource: row.consent_source,
    subscribedAt: row.subscribed_at,
    unsubscribedAt: row.unsubscribed_at,
    lastInteractionAt: row.last_interaction_at,
    lastAdvertisementId: row.last_advertisement_id || '',
    welcomeSentAt: row.welcome_sent_at,
  };
}

export function serializeGroup(row: AudienceGroupRow) {
  return {
    whatsappGroupId: row.whatsapp_group_id,
    name: row.name || '',
    memberCount: row.member_count === null ? null : Number(row.member_count),
    status: row.status,
    authorized: Boolean(row.authorized),
    allowsPromotions: Boolean(row.allows_promotions),
    lastSeenAt: row.last_seen_at,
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

  const existing = await one<AudienceRow>('SELECT * FROM whatsapp_audience WHERE phone = ?', [phone]);
  if (existing) {
    await run(
      `UPDATE whatsapp_audience SET
        whatsapp_id = CASE WHEN ? = '' THEN whatsapp_id ELSE ? END,
        display_name = CASE WHEN ? = '' THEN display_name ELSE ? END,
        consent_status = 'subscribed',
        consent_source = ?,
        subscribed_at = COALESCE(subscribed_at, ?),
        unsubscribed_at = NULL,
        last_interaction_at = ?,
        updated_at = ?
      WHERE id = ?`,
      [whatsappId, whatsappId, displayName, displayName, source, now, now, now, existing.id],
    );
    const updated = await one<AudienceRow>('SELECT * FROM whatsapp_audience WHERE id = ?', [existing.id]);
    return {
      recipient: serializeAudience(updated || existing),
      alreadySubscribed: existing.consent_status === 'subscribed',
      welcomeNeeded: !existing.welcome_sent_at,
    };
  }

  const id = newId();
  await run(
    `INSERT INTO whatsapp_audience
      (id, phone, whatsapp_id, display_name, consent_source, consent_status,
       subscribed_at, last_interaction_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'subscribed', ?, ?, ?, ?)`,
    [id, phone, whatsappId, displayName, source, now, now, now, now],
  );
  const inserted = await one<AudienceRow>('SELECT * FROM whatsapp_audience WHERE id = ?', [id]);
  return { recipient: serializeAudience(inserted!), alreadySubscribed: false, welcomeNeeded: true };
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
        (id, phone, consent_source, consent_status, unsubscribed_at, last_interaction_at, created_at, updated_at)
       VALUES (?, ?, ?, 'unsubscribed', ?, ?, ?, ?)`,
      [id, normalized, source, now, now, now, now],
    );
    return { unsubscribed: true, recipient: null };
  }
  await run(
    `UPDATE whatsapp_audience SET consent_status = 'unsubscribed', consent_source = ?,
            unsubscribed_at = ?, last_interaction_at = ?, updated_at = ?
      WHERE id = ?`,
    [source, now, now, now, existing.id],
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
      WHERE consent_status = 'subscribed'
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
  const counts = { total: 0, subscribed: 0, pending: 0, unsubscribed: 0 };
  for (const row of rows) {
    const value = Number(row.total) || 0;
    counts.total += value;
    if (row.consent_status === 'subscribed') counts.subscribed = value;
    else if (row.consent_status === 'pending') counts.pending = value;
    else if (row.consent_status === 'unsubscribed') counts.unsubscribed = value;
  }
  return counts;
}

export async function listAudience(status?: string) {
  const allowed = new Set(['pending', 'subscribed', 'unsubscribed']);
  const rows = allowed.has(String(status))
    ? await all<AudienceRow>(
        'SELECT * FROM whatsapp_audience WHERE consent_status = ? ORDER BY created_at DESC LIMIT 1000',
        [String(status)],
      )
    : await all<AudienceRow>('SELECT * FROM whatsapp_audience ORDER BY created_at DESC LIMIT 1000');
  return rows.map(serializeAudience);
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
    await run('UPDATE whatsapp_audience SET last_advertisement_id = ?, updated_at = ? WHERE phone = ?', [
      advertisementId,
      now,
      phone,
    ]);
  }
}

export async function syncGroups(
  groups: Array<{
    whatsappGroupId: string;
    name?: string;
    memberCount?: number | null;
    authorized?: boolean;
    allowsPromotions?: boolean;
  }>,
) {
  const now = isoNow();
  const seen: string[] = [];
  for (const group of groups.slice(0, 500)) {
    const jid = String(group.whatsappGroupId || '').trim().slice(0, 120);
    if (!jid || !jid.includes('@g.us')) continue;
    seen.push(jid);
    const name = String(group.name || '').slice(0, 200);
    const memberCount = Number.isFinite(Number(group.memberCount)) ? Math.trunc(Number(group.memberCount)) : null;
    const existing = await one<AudienceGroupRow>(
      'SELECT * FROM whatsapp_broadcast_groups WHERE whatsapp_group_id = ?',
      [jid],
    );
    if (existing) {
      // Authorization is owner-controlled. A group already authorized by the
      // owner keeps that state; a group found again after a restart does not
      // become authorized merely because it was rediscovered.
      const authorized = group.authorized === true ? 1 : existing.authorized;
      const allows = group.allowsPromotions === true ? 1 : existing.allows_promotions;
      await run(
        `UPDATE whatsapp_broadcast_groups SET name = ?, member_count = ?, status = 'joined',
                authorized = ?, allows_promotions = ?, last_seen_at = ?, updated_at = ?
          WHERE id = ?`,
        [name || existing.name, memberCount, authorized, allows, now, now, existing.id],
      );
    } else {
      await run(
        `INSERT INTO whatsapp_broadcast_groups
          (id, whatsapp_group_id, name, member_count, status, authorized, allows_promotions,
           last_seen_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'joined', ?, ?, ?, ?, ?)`,
        [
          newId(),
          jid,
          name,
          memberCount,
          group.authorized === true ? 1 : 0,
          group.allowsPromotions === true ? 1 : 0,
          now,
          now,
          now,
        ],
      );
    }
  }

  // A group the account is no longer a participant of must not receive ads.
  // Skip the sweep when the sync was truncated, so groups beyond the batch
  // limit are not marked as left by mistake.
  if (groups.length < 500) {
    const existing = await all<AudienceGroupRow>('SELECT * FROM whatsapp_broadcast_groups');
    for (const group of existing) {
      if (seen.includes(group.whatsapp_group_id) || group.status === 'left') continue;
      await run(
        "UPDATE whatsapp_broadcast_groups SET status = 'left', authorized = 0, updated_at = ? WHERE id = ?",
        [now, group.id],
      );
    }
  }

  return listGroups();
}

export async function listGroups(onlyAuthorized = false) {
  const rows = onlyAuthorized
    ? await all<AudienceGroupRow>(
        `SELECT * FROM whatsapp_broadcast_groups
          WHERE status = 'joined' AND authorized = 1 AND allows_promotions = 1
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
  await run(
    'UPDATE whatsapp_broadcast_groups SET authorized = ?, allows_promotions = ?, updated_at = ? WHERE id = ?',
    [authorized, allows, isoNow(), existing.id],
  );
  const updated = await one<AudienceGroupRow>('SELECT * FROM whatsapp_broadcast_groups WHERE id = ?', [existing.id]);
  return serializeGroup(updated!);
}
