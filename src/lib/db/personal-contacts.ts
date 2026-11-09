import 'server-only';

import type { InStatement } from '@libsql/client';
import { ApiError } from '@/lib/api';
import { all, batch, isoNow, newId, one, run } from '@/lib/db/client';
import { utcDayStart } from '@/lib/db/campaigns';
import { getSmsSettings, type SmsSettings } from '@/lib/db/sms-settings';
import { validatePhone } from '@/lib/sms/phone';

/**
 * Advertiser-owned contact lists.
 *
 * Importing a number from a device is not consent, and these rows are never
 * merged into the shared Quick Ads directory. Every query is scoped by the
 * owner id, so one advertiser can never see or use another advertiser's list.
 */

export type PersonalContact = {
  id: string;
  name: string;
  phone: string;
  source: string;
  consentConfirmedAt: string | null;
  createdAt: string;
};

export type ImportResult = {
  imported: number;
  duplicates: number;
  invalid: number;
  noPhone: number;
  received: number;
};

type PersonalRow = {
  id: string;
  owner_id: string;
  phone: string;
  display_name: string;
  import_source: string;
  consent_confirmed_at: string | null;
  created_at: string;
};

function chunk<T>(items: readonly T[], size: number): T[][] {
  const output: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    output.push(items.slice(index, index + size));
  }
  return output;
}

function serialize(row: PersonalRow): PersonalContact {
  return {
    id: row.id,
    name: row.display_name || '',
    phone: row.phone,
    source: row.import_source || 'device',
    consentConfirmedAt: row.consent_confirmed_at,
    createdAt: row.created_at,
  };
}

/**
 * The eligibility gate for a personal number. It mirrors the campaign queue:
 * confirmed permission, no STOP suppression, no DND registration or prior
 * opt-out on the same number, and the same spacing/frequency limits.
 */
function eligibility(settings: SmsSettings, now = new Date()) {
  const spacingCutoff = new Date(now.getTime() - settings.minSpacingHours * 3_600_000).toISOString();
  const todayCutoff = utcDayStart(now).toISOString();
  const weekCutoff = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  return {
    sql: `pc.consent_confirmed_at IS NOT NULL
      AND pc.phone LIKE '234%'
      AND LENGTH(pc.phone) = 13
      AND NOT EXISTS (SELECT 1 FROM sms_suppressions s WHERE s.phone = pc.phone)
      AND NOT EXISTS (
        SELECT 1 FROM sms_contacts c
         WHERE c.phone = pc.phone
           AND (c.dnd_status = 'registered' OR c.consent_status = 'unsubscribed')
      )
      AND NOT EXISTS (
        SELECT 1 FROM sms_messages recent
         WHERE recent.phone = pc.phone
           AND recent.status IN ('submitted','accepted','delivered')
           AND recent.submitted_at >= ?
      )
      AND (? <= 0 OR (
        SELECT COUNT(*) FROM sms_messages today
         WHERE today.phone = pc.phone
           AND today.status IN ('submitted','accepted','delivered')
           AND today.submitted_at >= ?
      ) < ?)
      AND (
        SELECT COUNT(*) FROM sms_messages week
         WHERE week.phone = pc.phone
           AND week.status IN ('submitted','accepted','delivered')
           AND week.submitted_at >= ?
      ) < ?`,
    args: [
      spacingCutoff,
      settings.dailyAdLimit,
      todayCutoff,
      settings.dailyAdLimit,
      weekCutoff,
      settings.weeklyAdLimit,
    ],
  };
}

/**
 * Saves selected device contacts for one advertiser. Numbers are normalised and
 * invalid, empty and duplicate rows are reported instead of failing the whole
 * import, so a large list always lands as much as it can.
 */
export async function importPersonalContacts(
  ownerId: string,
  input: { contacts: Array<{ name?: string; phone?: string }>; source?: string },
): Promise<ImportResult> {
  const now = isoNow();
  const source = String(input.source || 'device').slice(0, 20);
  const seen = new Set<string>();
  const rows: Array<{ phone: string; name: string }> = [];
  let invalid = 0;
  let noPhone = 0;

  for (const item of input.contacts) {
    const raw = String(item.phone || '').trim();
    if (!raw) {
      noPhone += 1;
      continue;
    }
    const validation = validatePhone(raw);
    if (!validation.valid) {
      invalid += 1;
      continue;
    }
    if (seen.has(validation.phone)) continue;
    seen.add(validation.phone);
    rows.push({ phone: validation.phone, name: String(item.name || '').trim().slice(0, 120) });
  }

  let imported = 0;
  for (const part of chunk(rows, 100)) {
    const statements: InStatement[] = part.map((row) => ({
      sql: `INSERT OR IGNORE INTO advertiser_contacts
              (id, owner_id, phone, display_name, import_source, consent_confirmed_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [newId(), ownerId, row.phone, row.name, source, now, now, now],
    }));
    const results = await batch(statements);
    for (const result of results) imported += Number(result.rowsAffected) || 0;
  }

  return {
    imported,
    duplicates: Math.max(0, rows.length - imported),
    invalid,
    noPhone,
    received: input.contacts.length,
  };
}

export async function listPersonalContacts(
  ownerId: string,
  input: { search?: string; page?: number; pageSize?: number } = {},
) {
  const pageSize = Math.min(100, Math.max(1, Math.trunc(input.pageSize || 25)));
  const page = Math.max(1, Math.trunc(input.page || 1));
  const search = String(input.search || '').trim();
  const conditions = ['pc.owner_id = ?'];
  const args: Array<string | number> = [ownerId];
  if (search) {
    conditions.push('(pc.display_name LIKE ? OR pc.phone LIKE ?)');
    args.push(`%${search}%`, `%${search.replace(/\D/g, '')}%`);
  }
  const where = conditions.join(' AND ');
  const rows = await all<PersonalRow>(
    `SELECT pc.* FROM advertiser_contacts pc
      WHERE ${where}
      ORDER BY pc.created_at DESC, pc.id DESC
      LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize],
  );
  const total = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM advertiser_contacts pc WHERE ${where}`,
    args,
  );
  const count = Number(total?.total) || 0;
  return {
    items: rows.map(serialize),
    page,
    pageSize,
    total: count,
    hasMore: page * pageSize < count,
  };
}

/** Deletes one of the owner's contacts; another owner's id never matches. */
export async function deletePersonalContact(ownerId: string, id: string) {
  const result = await run('DELETE FROM advertiser_contacts WHERE id = ? AND owner_id = ?', [id, ownerId]);
  if (Number(result.rowsAffected) === 0) {
    throw new ApiError(404, 'That contact is not in your list.');
  }
  return { deleted: true };
}

export async function personalContactStats(ownerId: string) {
  const settings = await getSmsSettings();
  const gate = eligibility(settings);
  const row = await one<{ total: number; eligible: number }>(
    `SELECT
       COUNT(*) AS total,
       COALESCE(SUM(CASE WHEN ${gate.sql} THEN 1 ELSE 0 END), 0) AS eligible
     FROM advertiser_contacts pc
     WHERE pc.owner_id = ?`,
    [...gate.args, ownerId],
  );
  return {
    total: Number(row?.total) || 0,
    eligible: Number(row?.eligible) || 0,
  };
}

export async function eligiblePersonalContactCount(ownerId: string) {
  const settings = await getSmsSettings();
  const gate = eligibility(settings);
  const row = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM advertiser_contacts pc
      WHERE pc.owner_id = ? AND ${gate.sql}`,
    [ownerId, ...gate.args],
  );
  return Number(row?.total) || 0;
}

/**
 * Eligible personal contacts in import order. `excludeSubmission` skips numbers
 * already planned for the given campaign.
 */
export async function eligiblePersonalContacts(
  ownerId: string,
  limit: number,
  options: { excludeSubmissionId?: string } = {},
) {
  const settings = await getSmsSettings();
  const gate = eligibility(settings);
  const args: Array<string | number> = [ownerId];
  let plannedClause = '';
  if (options.excludeSubmissionId) {
    plannedClause = `AND NOT EXISTS (
      SELECT 1 FROM campaign_recipients cr
       WHERE cr.submission_id = ? AND cr.phone = pc.phone
    )`;
    args.push(options.excludeSubmissionId);
  }
  args.push(...gate.args, Math.max(0, Math.trunc(limit)));
  return all<{ id: string; phone: string }>(
    `SELECT pc.id, pc.phone FROM advertiser_contacts pc
      WHERE pc.owner_id = ?
        AND ${gate.sql}
        ${plannedClause}
      ORDER BY pc.created_at ASC, pc.id ASC
      LIMIT ?`,
    args,
  );
}
