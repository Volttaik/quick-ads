import 'server-only';

import { ApiError } from '@/lib/api';
import { all, isoNow, newId, one, run, transaction } from '@/lib/db/client';
import type { ConsentStatus, GroupStatus, Recipient, WhatsAppGroup } from '@/lib/types';

export type RecipientRow = {
  id: string;
  owner_id: string;
  name: string;
  phone: string;
  whatsapp_id: string | null;
  category: string;
  consent_status: ConsentStatus;
  last_interaction_at: string | null;
  created_at: string;
  updated_at: string;
};

export type GroupRow = {
  id: string;
  owner_id: string;
  name: string;
  invite_url: string;
  whatsapp_group_id: string | null;
  status: GroupStatus;
  is_approved: number;
  allows_promotions: number;
  member_count: number | null;
  joined_at: string | null;
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
};

function recipientFromRow(row: RecipientRow): Recipient {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    whatsappId: row.whatsapp_id,
    category: row.category,
    consentStatus: row.consent_status,
    lastInteractionAt: row.last_interaction_at,
    createdAt: row.created_at,
  };
}

function groupFromRow(row: GroupRow): WhatsAppGroup {
  return {
    id: row.id,
    name: row.name,
    inviteUrl: row.invite_url,
    whatsappGroupId: row.whatsapp_group_id,
    status: row.status,
    isApproved: Boolean(row.is_approved),
    allowsPromotions: Boolean(row.allows_promotions),
    memberCount: row.member_count,
    joinedAt: row.joined_at,
    createdAt: row.created_at,
  };
}

export function normalizePhone(input: string) {
  const digits = input.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    throw new ApiError(422, 'Enter a phone number with 8 to 15 digits, including country code.');
  }
  return digits;
}

export async function listRecipients(ownerId: string) {
  const rows = await all<RecipientRow>(
    'SELECT * FROM recipients WHERE owner_id = ? ORDER BY created_at DESC',
    [ownerId],
  );
  return rows.map(recipientFromRow);
}

export async function createRecipient(
  ownerId: string,
  input: { name: string; phone: string; category?: string; consentStatus?: ConsentStatus },
) {
  const now = isoNow();
  const id = newId();
  const phone = normalizePhone(input.phone);
  const consent = input.consentStatus === 'subscribed' ? 'subscribed' : 'pending';
  try {
    await transaction(async (tx) => {
      await tx.execute({
        sql: `INSERT INTO recipients
          (id, owner_id, name, phone, category, consent_status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [id, ownerId, input.name.trim(), phone, input.category?.trim() || 'customer', consent, now, now],
      });
      await tx.execute({
        sql: `INSERT INTO recipient_consents (id, recipient_id, status, source, note, recorded_at)
          VALUES (?, ?, ?, 'manual', ?, ?)`,
        args: [newId(), id, consent, 'Created in Quick Ads', now],
      });
    });
  } catch (error) {
    if (String(error).includes('UNIQUE')) throw new ApiError(409, 'That phone number is already in your recipient list.');
    throw error;
  }
  const row = await one<RecipientRow>('SELECT * FROM recipients WHERE id = ?', [id]);
  if (!row) throw new ApiError(500, 'Recipient could not be loaded after creation.');
  return recipientFromRow(row);
}

export async function updateRecipient(
  ownerId: string,
  id: string,
  input: { name?: string; phone?: string; category?: string; consentStatus?: ConsentStatus },
) {
  const existing = await one<RecipientRow>('SELECT * FROM recipients WHERE id = ? AND owner_id = ?', [id, ownerId]);
  if (!existing) throw new ApiError(404, 'Recipient not found.');
  const now = isoNow();
  const phone = input.phone ? normalizePhone(input.phone) : existing.phone;
  const consent = input.consentStatus || existing.consent_status;

  try {
    await transaction(async (tx) => {
      await tx.execute({
        sql: `UPDATE recipients SET name = ?, phone = ?, category = ?, consent_status = ?, updated_at = ?
              WHERE id = ? AND owner_id = ?`,
        args: [input.name?.trim() || existing.name, phone, input.category?.trim() || existing.category, consent, now, id, ownerId],
      });
      if (input.consentStatus && input.consentStatus !== existing.consent_status) {
        await tx.execute({
          sql: `INSERT INTO recipient_consents (id, recipient_id, status, source, note, recorded_at)
                VALUES (?, ?, ?, 'dashboard', 'Changed in Quick Ads', ?)`,
          args: [newId(), id, consent, now],
        });
      }
    });
  } catch (error) {
    if (String(error).includes('UNIQUE')) throw new ApiError(409, 'That phone number is already in your recipient list.');
    throw error;
  }
  const row = await one<RecipientRow>('SELECT * FROM recipients WHERE id = ?', [id]);
  return recipientFromRow(row!);
}

export async function deleteRecipient(ownerId: string, id: string) {
  const result = await run('DELETE FROM recipients WHERE id = ? AND owner_id = ?', [id, ownerId]);
  if (result.rowsAffected === 0) throw new ApiError(404, 'Recipient not found.');
}

export async function eligibleRecipients(ownerId: string, ids: string[]) {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  return all<RecipientRow>(
    `SELECT * FROM recipients
     WHERE owner_id = ? AND consent_status = 'subscribed' AND id IN (${placeholders})`,
    [ownerId, ...ids],
  );
}

export async function listGroups(ownerId: string) {
  const rows = await all<GroupRow>('SELECT * FROM whatsapp_groups WHERE owner_id = ? ORDER BY created_at DESC', [ownerId]);
  return rows.map(groupFromRow);
}

export async function createGroup(
  ownerId: string,
  input: { name: string; inviteUrl: string; isApproved?: boolean; allowsPromotions?: boolean },
) {
  let url: URL;
  try {
    url = new URL(input.inviteUrl);
  } catch {
    throw new ApiError(422, 'Enter a valid WhatsApp group invitation URL.');
  }
  if (!/chat\.whatsapp\.com$/i.test(url.hostname) || !/^\/[A-Za-z0-9_-]+$/.test(url.pathname)) {
    throw new ApiError(422, 'Use a chat.whatsapp.com group invitation link.');
  }
  const now = isoNow();
  const id = newId();
  try {
    await run(
      `INSERT INTO whatsapp_groups
       (id, owner_id, name, invite_url, status, is_approved, allows_promotions, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'invited', ?, ?, ?, ?)`,
      [id, ownerId, input.name.trim(), url.toString(), input.isApproved ? 1 : 0, input.allowsPromotions ? 1 : 0, now, now],
    );
  } catch (error) {
    if (String(error).includes('UNIQUE')) throw new ApiError(409, 'That group invitation is already saved.');
    throw error;
  }
  const row = await one<GroupRow>('SELECT * FROM whatsapp_groups WHERE id = ?', [id]);
  return groupFromRow(row!);
}

export async function getGroup(ownerId: string, id: string) {
  const row = await one<GroupRow>('SELECT * FROM whatsapp_groups WHERE id = ? AND owner_id = ?', [id, ownerId]);
  if (!row) throw new ApiError(404, 'WhatsApp group not found.');
  return groupFromRow(row);
}

export async function updateGroup(
  ownerId: string,
  id: string,
  input: { name?: string; isApproved?: boolean; allowsPromotions?: boolean },
) {
  const row = await one<GroupRow>('SELECT * FROM whatsapp_groups WHERE id = ? AND owner_id = ?', [id, ownerId]);
  if (!row) throw new ApiError(404, 'WhatsApp group not found.');
  await run(
    `UPDATE whatsapp_groups SET name = ?, is_approved = ?, allows_promotions = ?, updated_at = ?
     WHERE id = ? AND owner_id = ?`,
    [
      input.name?.trim() || row.name,
      typeof input.isApproved === 'boolean' ? (input.isApproved ? 1 : 0) : row.is_approved,
      typeof input.allowsPromotions === 'boolean' ? (input.allowsPromotions ? 1 : 0) : row.allows_promotions,
      isoNow(),
      id,
      ownerId,
    ],
  );
  return groupFromRow((await one<GroupRow>('SELECT * FROM whatsapp_groups WHERE id = ?', [id]))!);
}

export async function recordGroupJoin(
  ownerId: string,
  id: string,
  metadata: { whatsappGroupId?: string; name?: string; memberCount?: number; status: GroupStatus; error?: string },
) {
  const row = await one<GroupRow>('SELECT * FROM whatsapp_groups WHERE id = ? AND owner_id = ?', [id, ownerId]);
  if (!row) throw new ApiError(404, 'WhatsApp group not found.');
  const now = isoNow();
  await run(
    `UPDATE whatsapp_groups SET
       name = ?, whatsapp_group_id = ?, status = ?, member_count = ?, joined_at = ?,
       last_checked_at = ?, updated_at = ?
     WHERE id = ? AND owner_id = ?`,
    [
      metadata.name || row.name,
      metadata.whatsappGroupId || row.whatsapp_group_id,
      metadata.status,
      metadata.memberCount ?? row.member_count,
      metadata.status === 'joined' ? now : row.joined_at,
      now,
      now,
      id,
      ownerId,
    ],
  );
  return groupFromRow((await one<GroupRow>('SELECT * FROM whatsapp_groups WHERE id = ?', [id]))!);
}

export async function deleteGroup(ownerId: string, id: string) {
  const active = await one<{ n: number }>(
    `SELECT COUNT(*) AS n FROM campaign_destinations cd
     JOIN campaigns c ON c.id = cd.campaign_id
     WHERE cd.group_id = ? AND c.owner_id = ? AND c.status IN ('queued', 'running', 'paused')`,
    [id, ownerId],
  );
  if (Number(active?.n) > 0) throw new ApiError(409, 'This group is used by an active campaign.');
  const result = await run('DELETE FROM whatsapp_groups WHERE id = ? AND owner_id = ?', [id, ownerId]);
  if (result.rowsAffected === 0) throw new ApiError(404, 'WhatsApp group not found.');
}

export async function eligibleGroups(ownerId: string, ids: string[]) {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  return all<GroupRow>(
    `SELECT * FROM whatsapp_groups
     WHERE owner_id = ? AND status = 'joined' AND is_approved = 1 AND allows_promotions = 1
       AND id IN (${placeholders})`,
    [ownerId, ...ids],
  );
}

export function groupFromDatabase(row: GroupRow) {
  return groupFromRow(row);
}

export function recipientFromDatabase(row: RecipientRow) {
  return recipientFromRow(row);
}
