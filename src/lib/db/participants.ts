import 'server-only';

import { all, isoNow, newId, one, run } from '@/lib/db/client';

/**
 * Participant directory for groups the Quick Ads WhatsApp account belongs to.
 *
 * Identity rules:
 *  - A phone JID (`<digits>@s.whatsapp.net`) is canonical when WhatsApp exposes
 *    one, and the digits become the searchable, messageable phone number.
 *  - An LID (`<digits>@lid`) is preserved verbatim when that is all WhatsApp
 *    gives us. No phone number is ever derived from it.
 *  - A person seen once by phone and once by LID is merged into one record.
 *  - Group membership never creates advertising consent. `consent_status`
 *    mirrors whatsapp_audience, which is only written by an explicit opt-in or
 *    STOP.
 */

const MAX_GROUPS = 500;
const MAX_PARTICIPANTS_PER_GROUP = 5000;
const MAX_PAGE_SIZE = 100;

type ParticipantRow = {
  id: string;
  whatsapp_id: string;
  identity_type: 'phone' | 'lid';
  phone: string | null;
  lid: string | null;
  display_name: string;
  status: 'active' | 'removed';
  consent_status: 'unknown' | 'subscribed' | 'unsubscribed';
  consent_source: string;
  audience_id: string | null;
  consent_at: string | null;
  unsubscribed_at: string | null;
  group_count: number;
  first_seen_at: string;
  last_seen_at: string;
  removed_at: string | null;
  last_advertisement_id: string | null;
  last_advertisement_at: string | null;
  advertisements_received: number;
  welcome_intro_sent: number;
  intro_sent_at: string | null;
  intro_message_id: string | null;
  intro_delivered_at: string | null;
  intro_read_at: string | null;
  intro_status: string;
  created_at: string;
  updated_at: string;
};

type MembershipRow = {
  participant_id: string;
  whatsapp_group_id: string;
  is_admin: number;
  status: 'active' | 'left';
  joined_at: string;
  last_seen_at: string;
  left_at: string | null;
};

export type ParticipantIdentity = {
  whatsappId: string;
  identityType: 'phone' | 'lid';
  phone: string | null;
  lid: string | null;
  displayName: string;
  isAdmin: boolean;
};

export type ParticipantGroupInput = {
  whatsappGroupId: string;
  participants?: Array<{
    id?: string;
    lid?: string;
    phoneNumber?: string;
    name?: string;
    admin?: string;
  }>;
  fingerprint?: string;
  memberCount?: number | null;
};

export type ParticipantDirectoryFilters = {
  q?: string;
  view?: string;
  group?: string;
  id?: string;
  page?: number;
  pageSize?: number;
};

function digits(value: unknown) {
  return String(value ?? '')
    .split('@')[0]
    .split(':')[0]
    .replace(/\D/g, '');
}

export function normalizePhone(value: unknown) {
  const raw = String(value ?? '').trim();
  if (raw.includes('@') && !raw.endsWith('@s.whatsapp.net')) return '';
  const number = digits(raw).replace(/^00/, '');
  if (!/^[1-9]\d{7,14}$/.test(number)) return '';
  return number;
}

export function parseWhatsAppJid(value: unknown) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const [localPart, server = ''] = raw.split('@');
  const local = String(localPart || '').split(':')[0].replace(/\D/g, '');
  if (!local) return null;
  if (!server) {
    const phone = normalizePhone(local);
    return phone ? { jid: `${phone}@s.whatsapp.net`, local: phone, kind: 'phone' as const } : null;
  }
  if (server === 's.whatsapp.net') {
    const phone = normalizePhone(local);
    return phone ? { jid: `${phone}@s.whatsapp.net`, local: phone, kind: 'phone' as const } : null;
  }
  if (server === 'lid' && /^\d{6,30}$/.test(local)) {
    return { jid: `${local}@lid`, local, kind: 'lid' as const };
  }
  return null;
}

/** Resolves one Baileys participant into a canonical, deduplicated identity. */
export function resolveParticipantIdentity(input: {
  id?: string;
  lid?: string;
  phoneNumber?: string;
  name?: string;
  admin?: string;
}): ParticipantIdentity | null {
  const phoneJid = parseWhatsAppJid(input.phoneNumber);
  const idJid = parseWhatsAppJid(input.id);
  const lidJid = parseWhatsAppJid(input.lid);

  const phone =
    (phoneJid?.kind === 'phone' ? phoneJid.local : '') ||
    (idJid?.kind === 'phone' ? idJid.local : '') ||
    '';
  const lid =
    (lidJid?.kind === 'lid' ? lidJid.local : '') ||
    (idJid?.kind === 'lid' ? idJid.local : '') ||
    (phoneJid?.kind === 'lid' ? phoneJid.local : '');

  if (!phone && !lid) return null;
  return {
    whatsappId: phone ? `${phone}@s.whatsapp.net` : `${lid}@lid`,
    identityType: phone ? 'phone' : 'lid',
    phone: phone || null,
    lid: lid || null,
    displayName: String(input.name || '').trim().slice(0, 120),
    isAdmin: input.admin === 'admin' || input.admin === 'superadmin',
  };
}

/** Owner-facing display value. Raw identifiers never reach the browser. */
export function maskParticipantPhone(value: string | null) {
  const number = digits(value);
  if (number.length < 6) return '';
  return `+${number.slice(0, 3)} ••• ••${number.slice(-3)}`;
}

function normalizeGroupJid(value: unknown) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const jid = raw.includes('@') ? raw : `${raw}@g.us`;
  return jid.endsWith('@g.us') ? jid.slice(0, 120) : '';
}

async function audienceForPhone(phone: string | null) {
  if (!phone) return null;
  return one<{
    id: string;
    consent_status: 'pending' | 'subscribed' | 'unsubscribed';
    consent_at: string | null;
    unsubscribed_at: string | null;
  }>('SELECT id, consent_status, consent_at, unsubscribed_at FROM whatsapp_audience WHERE phone = ?', [
    phone,
  ]);
}

async function mergeParticipant(sourceId: string, targetId: string) {
  if (sourceId === targetId) return;
  const memberships = await all<MembershipRow>(
    'SELECT * FROM whatsapp_group_participants WHERE participant_id = ?',
    [sourceId],
  );
  for (const membership of memberships) {
    const existing = await one<MembershipRow>(
      'SELECT * FROM whatsapp_group_participants WHERE participant_id = ? AND whatsapp_group_id = ?',
      [targetId, membership.whatsapp_group_id],
    );
    if (!existing) {
      await run(
        `UPDATE whatsapp_group_participants SET participant_id = ?
          WHERE participant_id = ? AND whatsapp_group_id = ?`,
        [targetId, sourceId, membership.whatsapp_group_id],
      );
      continue;
    }
    const active = existing.status === 'active' || membership.status === 'active';
    await run(
      `UPDATE whatsapp_group_participants
          SET status = ?, left_at = ?, joined_at = ?, last_seen_at = ?, is_admin = ?
        WHERE participant_id = ? AND whatsapp_group_id = ?`,
      [
        active ? 'active' : 'left',
        active ? null : existing.left_at || membership.left_at,
        existing.joined_at <= membership.joined_at ? existing.joined_at : membership.joined_at,
        existing.last_seen_at >= membership.last_seen_at ? existing.last_seen_at : membership.last_seen_at,
        existing.is_admin || membership.is_admin ? 1 : 0,
        targetId,
        membership.whatsapp_group_id,
      ],
    );
    await run(
      'DELETE FROM whatsapp_group_participants WHERE participant_id = ? AND whatsapp_group_id = ?',
      [sourceId, membership.whatsapp_group_id],
    );
  }

  const source = await one<ParticipantRow>('SELECT * FROM whatsapp_participants WHERE id = ?', [sourceId]);
  const target = await one<ParticipantRow>('SELECT * FROM whatsapp_participants WHERE id = ?', [targetId]);
  if (source && target) {
    // STOP is sticky: it wins over any other stored consent value.
    const consent =
      source.consent_status === 'unsubscribed' || target.consent_status === 'unsubscribed'
        ? 'unsubscribed'
        : source.consent_status === 'subscribed' || target.consent_status === 'subscribed'
          ? 'subscribed'
          : 'unknown';
    await run(
      `UPDATE whatsapp_participants
          SET display_name = CASE WHEN display_name = '' THEN ? ELSE display_name END,
              phone = COALESCE(phone, ?),
              lid = COALESCE(lid, ?),
              identity_type = CASE WHEN COALESCE(phone, ?) IS NULL THEN 'lid' ELSE 'phone' END,
              consent_status = ?,
              consent_source = CASE WHEN consent_source = '' THEN ? ELSE consent_source END,
              audience_id = COALESCE(audience_id, ?),
              consent_at = COALESCE(consent_at, ?),
              unsubscribed_at = COALESCE(unsubscribed_at, ?),
              first_seen_at = MIN(first_seen_at, ?),
              last_seen_at = MAX(last_seen_at, ?),
              welcome_intro_sent = MAX(welcome_intro_sent, ?),
              intro_sent_at = COALESCE(intro_sent_at, ?),
              intro_message_id = COALESCE(intro_message_id, ?),
              last_advertisement_at = COALESCE(last_advertisement_at, ?),
              advertisements_received = MAX(advertisements_received, ?),
              updated_at = ?
        WHERE id = ?`,
      [
        source.display_name,
        source.phone,
        source.lid,
        target.phone,
        consent,
        source.consent_source,
        source.audience_id,
        source.consent_at,
        source.unsubscribed_at,
        source.first_seen_at,
        source.last_seen_at,
        source.welcome_intro_sent,
        source.intro_sent_at,
        source.intro_message_id,
        source.last_advertisement_at,
        source.advertisements_received,
        isoNow(),
        targetId,
      ],
    );
  }
  await run('DELETE FROM whatsapp_participants WHERE id = ?', [sourceId]);
}

async function upsertParticipant(identity: ParticipantIdentity, now: string) {
  const [phoneMatch, lidMatch, idMatch] = await Promise.all([
    identity.phone
      ? one<ParticipantRow>('SELECT * FROM whatsapp_participants WHERE phone = ?', [identity.phone])
      : Promise.resolve(null),
    identity.lid
      ? one<ParticipantRow>('SELECT * FROM whatsapp_participants WHERE lid = ?', [identity.lid])
      : Promise.resolve(null),
    one<ParticipantRow>('SELECT * FROM whatsapp_participants WHERE whatsapp_id = ?', [identity.whatsappId]),
  ]);

  const candidates = [phoneMatch, idMatch, lidMatch].filter(
    (row): row is ParticipantRow => Boolean(row),
  );
  const unique = [...new Map(candidates.map((row) => [row.id, row])).values()];
  const canonical = unique[0] || null;

  for (const duplicate of unique.slice(1)) {
    await mergeParticipant(duplicate.id, canonical!.id);
  }

  const audience = await audienceForPhone(identity.phone);

  if (canonical) {
    const consent = audience
      ? audience.consent_status === 'subscribed'
        ? 'subscribed'
        : audience.consent_status === 'unsubscribed'
          ? 'unsubscribed'
          : canonical.consent_status
      : canonical.consent_status;
    await run(
      `UPDATE whatsapp_participants
          SET whatsapp_id = ?,
              identity_type = ?,
              phone = COALESCE(?, phone),
              lid = COALESCE(?, lid),
              display_name = CASE WHEN ? = '' THEN display_name ELSE ? END,
              status = 'active',
              removed_at = NULL,
              consent_status = ?,
              audience_id = COALESCE(?, audience_id),
              consent_at = COALESCE(consent_at, ?),
              unsubscribed_at = COALESCE(unsubscribed_at, ?),
              first_seen_at = MIN(first_seen_at, ?),
              last_seen_at = ?,
              updated_at = ?
        WHERE id = ?`,
      [
        identity.whatsappId,
        identity.identityType,
        identity.phone,
        identity.lid,
        identity.displayName,
        identity.displayName,
        consent,
        audience?.id ?? null,
        audience?.consent_at ?? null,
        audience?.unsubscribed_at ?? null,
        now,
        now,
        now,
        canonical.id,
      ],
    );
    return canonical.id;
  }

  const id = newId();
  await run(
    `INSERT INTO whatsapp_participants
      (id, whatsapp_id, identity_type, phone, lid, display_name, status, consent_status,
       consent_source, audience_id, consent_at, unsubscribed_at, group_count,
       first_seen_at, last_seen_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    [
      id,
      identity.whatsappId,
      identity.identityType,
      identity.phone,
      identity.lid,
      identity.displayName,
      audience?.consent_status === 'subscribed'
        ? 'subscribed'
        : audience?.consent_status === 'unsubscribed'
          ? 'unsubscribed'
          : 'unknown',
      audience ? 'audience_sync' : '',
      audience?.id ?? null,
      audience?.consent_at ?? null,
      audience?.unsubscribed_at ?? null,
      now,
      now,
      now,
      now,
    ],
  );
  return id;
}

async function upsertMembership(
  participantId: string,
  groupJid: string,
  isAdmin: boolean,
  now: string,
) {
  await run(
    `INSERT INTO whatsapp_group_participants
      (participant_id, whatsapp_group_id, is_admin, status, joined_at, last_seen_at, left_at)
     VALUES (?, ?, ?, 'active', ?, ?, NULL)
     ON CONFLICT(participant_id, whatsapp_group_id) DO UPDATE SET
       is_admin = excluded.is_admin,
       status = 'active',
       left_at = NULL,
       last_seen_at = excluded.last_seen_at`,
    [participantId, groupJid, isAdmin ? 1 : 0, now, now],
  );
}

/**
 * Synchronizes only the groups the bot reported as changed. A group without a
 * `participants` array is left untouched, which keeps incremental syncs cheap.
 * `fullSync` reconciles every group in the payload and removes memberships for
 * groups the account is no longer in.
 */
export async function syncGroupParticipants(
  groups: ParticipantGroupInput[],
  options: { fullSync?: boolean; removedGroupIds?: string[] } = {},
) {
  const now = isoNow();
  const touched: string[] = [];
  const participantIds = new Set<string>();
  let memberships = 0;
  let removedMemberships = 0;

  for (const group of groups.slice(0, MAX_GROUPS)) {
    const groupJid = normalizeGroupJid(group.whatsappGroupId);
    if (!groupJid) continue;
    if (!Array.isArray(group.participants)) continue;
    touched.push(groupJid);

    const seen = new Set<string>();
    for (const raw of group.participants.slice(0, MAX_PARTICIPANTS_PER_GROUP)) {
      const identity = resolveParticipantIdentity(raw);
      if (!identity) continue;
      const participantId = await upsertParticipant(identity, now);
      if (seen.has(participantId)) continue;
      seen.add(participantId);
      participantIds.add(participantId);
      await upsertMembership(participantId, groupJid, identity.isAdmin, now);
      memberships += 1;
    }

    // Anyone absent from the fresh participant list has left this group.
    const existing = await all<{ participant_id: string }>(
      `SELECT participant_id FROM whatsapp_group_participants
        WHERE whatsapp_group_id = ? AND status = 'active'`,
      [groupJid],
    );
    for (const row of existing) {
      if (seen.has(row.participant_id)) continue;
      await run(
        `UPDATE whatsapp_group_participants
            SET status = 'left', left_at = ?, last_seen_at = ?
          WHERE participant_id = ? AND whatsapp_group_id = ? AND status = 'active'`,
        [now, now, row.participant_id, groupJid],
      );
      removedMemberships += 1;
    }

    await run(
      `UPDATE whatsapp_broadcast_groups
          SET last_synced_at = ?, participant_fingerprint = ?, sync_error = '',
              member_count = COALESCE(?, member_count), updated_at = ?
        WHERE whatsapp_group_id = ?`,
      [
        now,
        String(group.fingerprint || '').slice(0, 200),
        Number.isFinite(Number(group.memberCount)) ? Math.trunc(Number(group.memberCount)) : null,
        now,
        groupJid,
      ],
    );
  }

  const removedGroups = (options.removedGroupIds || [])
    .map(normalizeGroupJid)
    .filter(Boolean)
    .slice(0, MAX_GROUPS);
  for (const groupJid of removedGroups) {
    const result = await run(
      `UPDATE whatsapp_group_participants
          SET status = 'left', left_at = ?, last_seen_at = ?
        WHERE whatsapp_group_id = ? AND status = 'active'`,
      [now, now, groupJid],
    );
    removedMemberships += result.rowsAffected;
  }

  if (options.fullSync === true && groups.length === 0) {
    const result = await run(
      `UPDATE whatsapp_group_participants
          SET status = 'left', left_at = ?, last_seen_at = ?
        WHERE status = 'active'`,
      [now, now],
    );
    removedMemberships += result.rowsAffected;
  }

  // One statement keeps every stored group count consistent after a merge,
  // join or leave.
  await run(
    `UPDATE whatsapp_participants
        SET group_count = (
          SELECT COUNT(*) FROM whatsapp_group_participants gp
           WHERE gp.participant_id = whatsapp_participants.id AND gp.status = 'active'
        )
      WHERE group_count <> (
        SELECT COUNT(*) FROM whatsapp_group_participants gp
         WHERE gp.participant_id = whatsapp_participants.id AND gp.status = 'active'
      )`,
  );

  // A person is "active" while they share a group with the bot or have an
  // explicit subscription. A STOP alone does not remove them from the
  // directory; it only removes them from private advertising.
  await run(
    `UPDATE whatsapp_participants
        SET status = CASE
              WHEN group_count > 0 OR consent_status = 'subscribed' THEN 'active'
              ELSE 'removed'
            END,
            removed_at = CASE
              WHEN group_count = 0 AND consent_status <> 'subscribed' THEN COALESCE(removed_at, ?)
              ELSE NULL
            END,
            updated_at = ?
      WHERE status <> CASE
              WHEN group_count > 0 OR consent_status = 'subscribed' THEN 'active'
              ELSE 'removed'
            END`,
    [now, now],
  );

  return {
    groups: touched.length,
    participants: participantIds.size,
    memberships,
    removedMemberships,
    removedGroups: removedGroups.length,
  };
}

/**
 * Mirrors an explicit opt-in or STOP into the participant directory. Called
 * only from the audience opt-in/opt-out paths, never from group sync.
 */
export async function syncParticipantConsent(input: {
  phone: string;
  consent: 'subscribed' | 'unsubscribed';
  source?: string;
  whatsappId?: string;
  displayName?: string;
}) {
  const phone = normalizePhone(input.phone);
  if (!phone) return { updated: false };
  const now = isoNow();
  const audience = await one<{ id: string }>('SELECT id FROM whatsapp_audience WHERE phone = ?', [phone]);
  const existing = await one<ParticipantRow>('SELECT * FROM whatsapp_participants WHERE phone = ?', [phone]);
  const source = String(input.source || 'whatsapp_message').slice(0, 60);

  if (!existing) {
    await run(
      `INSERT OR IGNORE INTO whatsapp_participants
        (id, whatsapp_id, identity_type, phone, lid, display_name, status, consent_status,
         consent_source, audience_id, consent_at, unsubscribed_at, group_count,
         first_seen_at, last_seen_at, created_at, updated_at)
       VALUES (?, ?, 'phone', ?, NULL, ?, 'active', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      [
        newId(),
        `${phone}@s.whatsapp.net`,
        phone,
        String(input.displayName || '').trim().slice(0, 120),
        input.consent,
        source,
        audience?.id ?? null,
        input.consent === 'subscribed' ? now : null,
        input.consent === 'unsubscribed' ? now : null,
        now,
        now,
        now,
        now,
      ],
    );
    return { updated: true, created: true };
  }

  if (input.consent === 'unsubscribed') {
    await run(
      `UPDATE whatsapp_participants
          SET consent_status = 'unsubscribed', consent_source = ?, unsubscribed_at = ?,
              audience_id = COALESCE(?, audience_id),
              status = CASE WHEN group_count > 0 THEN 'active' ELSE status END,
              updated_at = ?
        WHERE id = ?`,
      [source, now, audience?.id ?? null, now, existing.id],
    );
  } else {
    await run(
      `UPDATE whatsapp_participants
          SET consent_status = 'subscribed', consent_source = ?,
              consent_at = COALESCE(consent_at, ?), unsubscribed_at = NULL,
              audience_id = COALESCE(?, audience_id), status = 'active', removed_at = NULL,
              updated_at = ?
        WHERE id = ?`,
      [source, now, audience?.id ?? null, now, existing.id],
    );
  }
  return { updated: true, created: false };
}

/** Persists the introduction state on the participant record as well. */
export async function markParticipantIntro(phone: string, messageId = '') {
  const number = normalizePhone(phone);
  if (!number) return;
  const now = isoNow();
  await run(
    `UPDATE whatsapp_participants
        SET welcome_intro_sent = 1,
            intro_sent_at = COALESCE(intro_sent_at, ?),
            intro_message_id = COALESCE(intro_message_id, ?),
            intro_status = CASE
              WHEN intro_status IN ('delivered', 'read') THEN intro_status
              ELSE 'sent'
            END,
            updated_at = ?
      WHERE phone = ?`,
    [now, String(messageId || '').slice(0, 200), now, number],
  );
}

/** Applies a WhatsApp delivery receipt to the stored introduction. */
export async function applyParticipantIntroReceipt(
  phone: string,
  status: 'delivered' | 'read',
  at = isoNow(),
) {
  const number = normalizePhone(phone);
  if (!number) return;
  if (status === 'read') {
    await run(
      `UPDATE whatsapp_participants
          SET intro_status = 'read',
              intro_delivered_at = COALESCE(intro_delivered_at, ?),
              intro_read_at = COALESCE(intro_read_at, ?),
              updated_at = ?
        WHERE phone = ? AND intro_message_id IS NOT NULL`,
      [at, at, at, number],
    );
    return;
  }
  await run(
    `UPDATE whatsapp_participants
        SET intro_status = CASE WHEN intro_status = 'read' THEN 'read' ELSE 'delivered' END,
            intro_delivered_at = COALESCE(intro_delivered_at, ?),
            updated_at = ?
      WHERE phone = ? AND intro_message_id IS NOT NULL`,
    [at, at, number],
  );
}

export async function markParticipantAdvertisement(
  phone: string,
  advertisementId: string,
) {
  const number = normalizePhone(phone);
  if (!number) return;
  const now = isoNow();
  await run(
    `UPDATE whatsapp_participants
        SET last_advertisement_id = ?, last_advertisement_at = ?,
            advertisements_received = advertisements_received + 1, updated_at = ?
      WHERE phone = ?`,
    [advertisementId, now, now, number],
  );
}

function participantViewCondition(view: string) {
  switch (view) {
    case 'new':
      return { sql: 'p.first_seen_at >= ?', dynamic: true };
    case 'multi':
      return { sql: 'p.group_count > 1', dynamic: false };
    case 'removed':
      return { sql: "p.status = 'removed'", dynamic: false };
    case 'eligible':
      // Private advertising is open to every active participant whose phone is
      // known, unless they replied STOP. Opt-in is not required.
      return {
        sql:
          "p.phone IS NOT NULL AND p.status = 'active' AND p.consent_status <> 'unsubscribed' " +
          "AND NOT EXISTS (SELECT 1 FROM whatsapp_audience a WHERE a.phone = p.phone " +
          "AND a.consent_status = 'unsubscribed')",
        dynamic: false,
      };
    case 'unsubscribed':
      return { sql: "p.consent_status = 'unsubscribed'", dynamic: false };
    default:
      return { sql: '', dynamic: false };
  }
}

export async function listParticipants(filters: ParticipantDirectoryFilters = {}) {
  const page = Math.max(1, Math.trunc(Number(filters.page) || 1));
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(5, Math.trunc(Number(filters.pageSize) || 20)));
  const now = isoNow();
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();

  const conditions: string[] = [];
  const args: Array<string | number> = [];

  const view = participantViewCondition(String(filters.view || 'all'));
  if (view.sql) {
    conditions.push(view.sql);
    if (view.dynamic) args.push(weekAgo);
  }

  const group = normalizeGroupJid(filters.group);
  if (group) {
    conditions.push(
      `EXISTS (SELECT 1 FROM whatsapp_group_participants gp
                WHERE gp.participant_id = p.id AND gp.whatsapp_group_id = ? AND gp.status = 'active')`,
    );
    args.push(group);
  }

  const search = String(filters.q || '').trim().slice(0, 80);
  if (search) {
    const like = `%${search.replace(/[%_]/g, '')}%`;
    const searchDigits = search.replace(/\D/g, '');
    if (searchDigits.length >= 4) {
      conditions.push('(p.display_name LIKE ? OR p.phone LIKE ?)');
      args.push(like, `%${searchDigits}%`);
    } else {
      conditions.push('p.display_name LIKE ?');
      args.push(like);
    }
  }

  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM whatsapp_participants p${where}`,
    args,
  );
  const total = Number(totalRow?.total) || 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pages);
  const offset = (safePage - 1) * pageSize;

  const rows = await all<ParticipantRow>(
    `SELECT p.* FROM whatsapp_participants p${where}
      ORDER BY p.last_seen_at DESC
      LIMIT ? OFFSET ?`,
    [...args, pageSize, offset],
  );

  const ids = rows.map((row) => row.id);
  const memberships = ids.length
    ? await all<{ participant_id: string; whatsapp_group_id: string; status: string; is_admin: number }>(
        `SELECT participant_id, whatsapp_group_id, status, is_admin
           FROM whatsapp_group_participants
          WHERE participant_id IN (${ids.map(() => '?').join(',')}) AND status = 'active'`,
        ids,
      )
    : [];
  const groupNames = new Map(
    (
      await all<{ whatsapp_group_id: string; name: string }>(
        'SELECT whatsapp_group_id, name FROM whatsapp_broadcast_groups',
      )
    ).map((group) => [group.whatsapp_group_id, group.name]),
  );
  const groupsByParticipant = new Map<string, Array<{ name: string; isAdmin: boolean }>>();
  for (const membership of memberships) {
    const list = groupsByParticipant.get(membership.participant_id) || [];
    list.push({
      name: groupNames.get(membership.whatsapp_group_id) || 'WhatsApp group',
      isAdmin: Boolean(membership.is_admin),
    });
    groupsByParticipant.set(membership.participant_id, list);
  }

  return {
    participants: rows.map((row) => ({
      id: row.id,
      identityType: row.identity_type,
      phone: maskParticipantPhone(row.phone),
      phoneAvailable: Boolean(row.phone),
      displayName: row.display_name || '',
      status: row.status,
      consentStatus: row.consent_status,
      consentAt: row.consent_at,
      unsubscribedAt: row.unsubscribed_at,
      groupCount: Number(row.group_count) || 0,
      groups: (groupsByParticipant.get(row.id) || []).slice(0, 12),
      firstSeenAt: row.first_seen_at,
      lastSeenAt: row.last_seen_at,
      removedAt: row.removed_at,
      lastAdvertisementAt: row.last_advertisement_at,
      advertisementsReceived: Number(row.advertisements_received) || 0,
      intro: {
        sent: Boolean(row.welcome_intro_sent),
        sentAt: row.intro_sent_at,
        status: row.intro_status,
      },
    })),
    pagination: { page: safePage, pageSize, total, pages },
    counts: await participantCounts(),
    directory: await participantGroupSummary(),
    generatedAt: now,
  };
}

/**
 * Private-advertising recipients derived from discovered group participants.
 * This intentionally does not require opt-in: anyone can be messaged until
 * they reply STOP, which removes them from this list immediately.
 *
 * Only the HMAC-protected internal API calls this; the owner directory keeps
 * masked phone numbers.
 */
export async function listMessageableParticipants(limit = 5000) {
  const size = Math.min(Math.max(Math.trunc(Number(limit)) || 5000, 1), 5000);
  const rows = await all<{
    id: string;
    phone: string | null;
    display_name: string;
    last_seen_at: string;
  }>(
    `SELECT p.id, p.phone, p.display_name, p.last_seen_at
       FROM whatsapp_participants p
      WHERE p.phone IS NOT NULL
        AND p.status = 'active'
        AND p.consent_status <> 'unsubscribed'
        AND NOT EXISTS (
          SELECT 1 FROM whatsapp_audience a
           WHERE a.phone = p.phone AND a.consent_status = 'unsubscribed'
        )
      ORDER BY p.last_seen_at DESC
      LIMIT ?`,
    [size],
  );
  return rows
    .filter((row): row is typeof row & { phone: string } => Boolean(row.phone))
    .map((row) => ({
      id: row.id,
      phone: row.phone,
      whatsappId: row.phone,
      displayName: row.display_name || '',
      consentStatus: 'group_participant',
    }));
}

export async function participantCounts() {
  const totals = await one<{
    total: number;
    active: number;
    removed: number;
    multi: number;
    eligible: number;
    unsubscribed: number;
    new: number;
    introSent: number;
  }>(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
       SUM(CASE WHEN status = 'removed' THEN 1 ELSE 0 END) AS removed,
       SUM(CASE WHEN group_count > 1 THEN 1 ELSE 0 END) AS multi,
       SUM(CASE WHEN phone IS NOT NULL AND status = 'active'
                 AND consent_status <> 'unsubscribed'
                 AND NOT EXISTS (SELECT 1 FROM whatsapp_audience a
                                  WHERE a.phone = whatsapp_participants.phone
                                    AND a.consent_status = 'unsubscribed')
                THEN 1 ELSE 0 END) AS eligible,
       SUM(CASE WHEN consent_status = 'unsubscribed' THEN 1 ELSE 0 END) AS unsubscribed,
       SUM(CASE WHEN first_seen_at >= ? THEN 1 ELSE 0 END) AS new,
       SUM(CASE WHEN welcome_intro_sent = 1 THEN 1 ELSE 0 END) AS introSent
     FROM whatsapp_participants`,
    [new Date(Date.now() - 7 * 86_400_000).toISOString()],
  );
  const memberships = await one<{ active: number; left: number }>(
    `SELECT
       SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
       SUM(CASE WHEN status = 'left' THEN 1 ELSE 0 END) AS left
     FROM whatsapp_group_participants`,
  );
  const groups = await one<{ total: number; synced: number }>(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN last_synced_at IS NOT NULL THEN 1 ELSE 0 END) AS synced
       FROM whatsapp_broadcast_groups WHERE status = 'joined'`,
  );
  return {
    total: Number(totals?.total) || 0,
    active: Number(totals?.active) || 0,
    removed: Number(totals?.removed) || 0,
    multiGroup: Number(totals?.multi) || 0,
    eligible: Number(totals?.eligible) || 0,
    unsubscribed: Number(totals?.unsubscribed) || 0,
    newLast7Days: Number(totals?.new) || 0,
    introSent: Number(totals?.introSent) || 0,
    activeMemberships: Number(memberships?.active) || 0,
    leftMemberships: Number(memberships?.left) || 0,
    groups: Number(groups?.total) || 0,
    syncedGroups: Number(groups?.synced) || 0,
  };
}

export async function participantGroupSummary() {
  const rows = await all<{
    whatsapp_group_id: string;
    name: string;
    member_count: number | null;
    status: string;
    authorized: number;
    last_synced_at: string | null;
    sync_error: string;
    participants: number;
    admins: number;
  }>(
    `SELECT g.whatsapp_group_id, g.name, g.member_count, g.status, g.authorized,
            g.last_synced_at, g.sync_error,
            (SELECT COUNT(*) FROM whatsapp_group_participants gp
              WHERE gp.whatsapp_group_id = g.whatsapp_group_id AND gp.status = 'active') AS participants,
            (SELECT COUNT(*) FROM whatsapp_group_participants gp
              WHERE gp.whatsapp_group_id = g.whatsapp_group_id AND gp.status = 'active'
                AND gp.is_admin = 1) AS admins
       FROM whatsapp_broadcast_groups g
      WHERE g.status = 'joined'
      ORDER BY g.name ASC`,
  );
  return rows.map((row) => ({
    whatsappGroupId: row.whatsapp_group_id,
    name: row.name || '',
    memberCount: row.member_count === null ? null : Number(row.member_count),
    participantCount: Number(row.participants) || 0,
    adminCount: Number(row.admins) || 0,
    authorized: Boolean(row.authorized),
    lastSyncedAt: row.last_synced_at,
    syncStatus: row.sync_error ? 'error' : row.last_synced_at ? 'synced' : 'pending',
    syncError: row.sync_error || '',
  }));
}

export async function participantDetail(id: string) {
  const participantId = String(id || '').trim().slice(0, 80);
  if (!participantId) return null;
  const row = await one<ParticipantRow>('SELECT * FROM whatsapp_participants WHERE id = ?', [participantId]);
  if (!row) return null;

  const memberships = await all<MembershipRow>(
    'SELECT * FROM whatsapp_group_participants WHERE participant_id = ? ORDER BY status ASC, last_seen_at DESC',
    [row.id],
  );
  const groupNames = new Map(
    (
      await all<{ whatsapp_group_id: string; name: string }>(
        'SELECT whatsapp_group_id, name FROM whatsapp_broadcast_groups',
      )
    ).map((group) => [group.whatsapp_group_id, group.name]),
  );

  const deliveries = row.phone
    ? await all<{
        destination_type: string;
        status: string;
        sent_at: string | null;
        delivered_at: string | null;
        read_at: string | null;
      }>(
        `SELECT destination_type, status, sent_at, delivered_at, read_at
           FROM advertisement_distributions
          WHERE destination_address = ? AND destination_type = 'recipient'
          ORDER BY sent_at DESC LIMIT 10`,
        [row.phone],
      )
    : [];

  return {
    participant: {
      id: row.id,
      identityType: row.identity_type,
      phone: maskParticipantPhone(row.phone),
      phoneAvailable: Boolean(row.phone),
      displayName: row.display_name || '',
      status: row.status,
      consentStatus: row.consent_status,
      consentSource: row.consent_source,
      consentAt: row.consent_at,
      unsubscribedAt: row.unsubscribed_at,
      groupCount: Number(row.group_count) || 0,
      firstSeenAt: row.first_seen_at,
      lastSeenAt: row.last_seen_at,
      removedAt: row.removed_at,
      lastAdvertisementAt: row.last_advertisement_at,
      advertisementsReceived: Number(row.advertisements_received) || 0,
      intro: {
        sent: Boolean(row.welcome_intro_sent),
        sentAt: row.intro_sent_at,
        status: row.intro_status,
        deliveredAt: row.intro_delivered_at,
        readAt: row.intro_read_at,
      },
    },
    groups: memberships.map((membership) => ({
      name: groupNames.get(membership.whatsapp_group_id) || 'WhatsApp group',
      status: membership.status,
      isAdmin: Boolean(membership.is_admin),
      joinedAt: membership.joined_at,
      lastSeenAt: membership.last_seen_at,
      leftAt: membership.left_at,
    })),
    deliveries: deliveries.map((delivery) => ({
      type: delivery.destination_type,
      status: delivery.status,
      sentAt: delivery.sent_at,
      deliveredAt: delivery.delivered_at,
      readAt: delivery.read_at,
    })),
  };
}
