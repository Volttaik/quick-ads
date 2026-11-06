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
  source: string;
  subscribed_at: string | null;
  last_interaction_at: string | null;
  last_sent_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type RecipientDirectoryOptions = {
  search?: string;
  status?: ConsentStatus | 'all';
  page?: number;
  pageSize?: number;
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
    source: row.source || 'manual',
    subscribedAt: row.subscribed_at,
    lastSentAt: row.last_sent_at || null,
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

export async function recipientConsentCounts(ownerId: string) {
  const row = await one<{ total: number; subscribed: number; pending: number; unsubscribed: number }>(
    `SELECT COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN consent_status = 'subscribed' THEN 1 ELSE 0 END), 0) AS subscribed,
      COALESCE(SUM(CASE WHEN consent_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
      COALESCE(SUM(CASE WHEN consent_status = 'unsubscribed' THEN 1 ELSE 0 END), 0) AS unsubscribed
     FROM recipients WHERE owner_id = ?`,
    [ownerId],
  );
  return {
    total: Number(row?.total) || 0,
    subscribed: Number(row?.subscribed) || 0,
    pending: Number(row?.pending) || 0,
    unsubscribed: Number(row?.unsubscribed) || 0,
  };
}

/**
 * Paged, searchable directory. Search and pagination are opt-in so the
 * campaign picker can still load the full consented list in one request.
 */
export async function listRecipientDirectory(ownerId: string, options: RecipientDirectoryOptions = {}) {
  const page = Math.max(1, Math.floor(options.page || 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(options.pageSize || 25)));
  const where = ['r.owner_id = ?'];
  const args: Array<string | number> = [ownerId];

  if (options.status && options.status !== 'all') {
    where.push('r.consent_status = ?');
    args.push(options.status);
  }
  const search = options.search?.trim();
  if (search) {
    where.push('(r.name LIKE ? OR r.phone LIKE ?)');
    args.push(`%${search}%`, `%${search}%`);
  }

  const whereSql = where.join(' AND ');
  const count = await one<{ total: number }>(`SELECT COUNT(*) AS total FROM recipients r WHERE ${whereSql}`, args);
  const rows = await all<RecipientRow>(
    `SELECT r.*,
       (SELECT MAX(cd.delivered_at) FROM campaign_destinations cd WHERE cd.recipient_id = r.id) AS last_sent_at
     FROM recipients r WHERE ${whereSql}
     ORDER BY r.created_at DESC LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize],
  );

  return {
    recipients: rows.map(recipientFromRow),
    pagination: {
      page,
      pageSize,
      total: Number(count?.total) || 0,
      pages: Math.max(1, Math.ceil((Number(count?.total) || 0) / pageSize)),
    },
    counts: await recipientConsentCounts(ownerId),
  };
}

export async function createRecipient(
  ownerId: string,
  input: { name: string; phone: string; category?: string; consentStatus?: ConsentStatus; source?: string },
) {
  const now = isoNow();
  const id = newId();
  const phone = normalizePhone(input.phone);
  const consent = input.consentStatus === 'subscribed' ? 'subscribed' : 'pending';
  const source = (input.source || 'manual').trim().slice(0, 60) || 'manual';
  try {
    await transaction(async (tx) => {
      await tx.execute({
        sql: `INSERT INTO recipients
          (id, owner_id, name, phone, category, consent_status, source, subscribed_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          ownerId,
          input.name.trim(),
          phone,
          input.category?.trim() || 'customer',
          consent,
          source,
          consent === 'subscribed' ? now : null,
          now,
          now,
        ],
      });
      await tx.execute({
        sql: `INSERT INTO recipient_consents (id, recipient_id, status, source, note, recorded_at)
          VALUES (?, ?, ?, ?, ?, ?)`,
        args: [newId(), id, consent, source, 'Created in Quick Ads', now],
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
        sql: `UPDATE recipients
              SET name = ?, phone = ?, category = ?, consent_status = ?, subscribed_at = ?, updated_at = ?
              WHERE id = ? AND owner_id = ?`,
        args: [
          input.name?.trim() || existing.name,
          phone,
          input.category?.trim() || existing.category,
          consent,
          consent === 'subscribed' ? existing.subscribed_at || now : existing.subscribed_at,
          now,
          id,
          ownerId,
        ],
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

export async function findGroupByInvite(ownerId: string, inviteUrl: string) {
  const row = await one<GroupRow>(
    'SELECT * FROM whatsapp_groups WHERE owner_id = ? AND invite_url = ?',
    [ownerId, inviteUrl],
  );
  return row ? groupFromRow(row) : null;
}

const CONSENT_TOKENS: Record<string, ConsentStatus> = {
  subscribed: 'subscribed',
  yes: 'subscribed',
  true: 'subscribed',
  'opt-in': 'subscribed',
  'opted-in': 'subscribed',
  consented: 'subscribed',
  unsubscribed: 'unsubscribed',
  no: 'unsubscribed',
  false: 'unsubscribed',
  stop: 'unsubscribed',
  'opted-out': 'unsubscribed',
  pending: 'pending',
};

function splitContactLine(line: string) {
  return line.split(/[,;\t]+/).map((part) => part.trim()).filter(Boolean);
}

/**
 * Imports an authorized contact list. Rows without an explicit consent value
 * are stored as pending, so an imported number can never be messaged until
 * someone records consent.
 */
export async function importRecipients(ownerId: string, input: { text: string; source?: string }) {
  const source = (input.source || 'import').trim().slice(0, 60) || 'import';
  const rawLines = input.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (rawLines.length === 0) throw new ApiError(422, 'Paste at least one contact to import.');
  if (rawLines.length > 1000) throw new ApiError(422, 'Import up to 1,000 contacts at a time.');

  const firstCells = splitContactLine(rawLines[0]);
  const looksLikeHeader =
    firstCells.length > 1 &&
    firstCells.some((cell) => /^(name|full name|phone|whatsapp|number|category|consent|consent status)$/i.test(cell)) &&
    !/\d{7,}/.test(rawLines[0]);
  const lines = looksLikeHeader ? rawLines.slice(1) : rawLines;
  if (lines.length === 0) throw new ApiError(422, 'The import only contained a header row.');

  const now = isoNow();
  const jobId = newId();
  await run(
    `INSERT INTO whatsapp_import_jobs (id, owner_id, source, total_rows, status, created_at)
     VALUES (?, ?, ?, ?, 'processing', ?)`,
    [jobId, ownerId, source, lines.length, now],
  );

  const existingRows = await all<{ phone: string }>('SELECT phone FROM recipients WHERE owner_id = ?', [ownerId]);
  const existing = new Set(existingRows.map((row) => String(row.phone)));
  const seen = new Set<string>();
  let imported = 0;
  let duplicates = 0;
  let invalid = 0;

  for (const line of lines) {
    const cells = splitContactLine(line);
    const phoneIndex = cells.findIndex((cell) => cell.replace(/\D/g, '').length >= 8);
    if (phoneIndex < 0) {
      invalid += 1;
      continue;
    }

    let phone: string;
    try {
      phone = normalizePhone(cells[phoneIndex]);
    } catch {
      invalid += 1;
      continue;
    }
    if (seen.has(phone) || existing.has(phone)) {
      duplicates += 1;
      continue;
    }
    seen.add(phone);

    const consentCell = cells.find((cell) => CONSENT_TOKENS[cell.toLowerCase()]);
    const consent = consentCell ? CONSENT_TOKENS[consentCell.toLowerCase()] : 'pending';
    const remaining = cells.filter((cell) => cell !== consentCell);
    const name = remaining.slice(0, phoneIndex).join(' ').trim() || `Contact ${phone.slice(-4)}`;
    const categoryCell = remaining[phoneIndex + 1];
    const category = categoryCell && categoryCell.length <= 40 ? categoryCell : 'customer';

    try {
      const id = newId();
      await run(
        `INSERT INTO recipients
          (id, owner_id, name, phone, category, consent_status, source, subscribed_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, ownerId, name.slice(0, 120), phone, category, consent, source, consent === 'subscribed' ? now : null, now, now],
      );
      await run(
        `INSERT INTO recipient_consents (id, recipient_id, status, source, note, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [newId(), id, consent, source, `Imported from ${source}`, now],
      );
      imported += 1;
    } catch (error) {
      if (String(error).includes('UNIQUE')) duplicates += 1;
      else {
        invalid += 1;
        console.error('[quick-ads] contact import row failed', error);
      }
    }
  }

  await run(
    `UPDATE whatsapp_import_jobs
     SET imported_rows = ?, duplicate_rows = ?, invalid_rows = ?, status = 'completed', finished_at = ?
     WHERE id = ? AND owner_id = ?`,
    [imported, duplicates, invalid, isoNow(), jobId, ownerId],
  );

  return {
    job: { id: jobId, source, total: lines.length, imported, duplicates, invalid },
    counts: await recipientConsentCounts(ownerId),
  };
}

export function groupFromDatabase(row: GroupRow) {
  return groupFromRow(row);
}

export function recipientFromDatabase(row: RecipientRow) {
  return recipientFromRow(row);
}
