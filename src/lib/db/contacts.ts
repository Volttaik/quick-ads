import 'server-only';

import { ApiError } from '@/lib/api';
import { all, isoNow, newId, one, run } from '@/lib/db/client';
import { getSmsSettings } from '@/lib/db/sms-settings';
import { maskPhone, normalizePhone, validatePhone } from '@/lib/sms/phone';

export type ContactStatus = 'subscribed' | 'pending' | 'unsubscribed';
export type ApprovalStatus = 'approved' | 'pending' | 'rejected';
export type DndStatus = 'unknown' | 'clear' | 'registered';

export type Contact = {
  id: string;
  phone: string;
  displayName: string;
  consentStatus: ContactStatus;
  consentSource: string;
  consentAt: string | null;
  subscribedAt: string | null;
  unsubscribedAt: string | null;
  approvalStatus: ApprovalStatus;
  approvedAt: string | null;
  dndStatus: DndStatus;
  dndCheckedAt: string | null;
  lastAdvertisementAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type ContactRow = {
  id: string;
  phone: string;
  display_name: string;
  consent_status: ContactStatus;
  consent_source: string;
  consent_at: string | null;
  subscribed_at: string | null;
  unsubscribed_at: string | null;
  approval_status: ApprovalStatus;
  approved_at: string | null;
  dnd_status: DndStatus;
  dnd_checked_at: string | null;
  last_advertisement_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Customer-facing contact rows never include the raw phone number. */
export function serializeContact(row: ContactRow, options: { reveal?: boolean } = {}): Contact & { maskedPhone: string } {
  return {
    id: row.id,
    phone: options.reveal ? row.phone : maskPhone(row.phone),
    maskedPhone: maskPhone(row.phone),
    displayName: row.display_name || '',
    consentStatus: row.consent_status,
    consentSource: row.consent_source || '',
    consentAt: row.consent_at,
    subscribedAt: row.subscribed_at,
    unsubscribedAt: row.unsubscribed_at,
    approvalStatus: row.approval_status,
    approvedAt: row.approved_at,
    dndStatus: row.dnd_status,
    dndCheckedAt: row.dnd_checked_at,
    lastAdvertisementAt: row.last_advertisement_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** A number is eligible only with explicit consent, approval and a clear DND check. */
export async function isContactMessageable(phone: string) {
  const normalized = normalizePhone(phone);
  if (!normalized) return false;
  const row = await one<{ eligible: number }>(
    `SELECT EXISTS (
       SELECT 1 FROM sms_contacts c
        WHERE c.phone = ?
          AND c.consent_status = 'subscribed'
          AND c.approval_status = 'approved'
          AND c.dnd_status <> 'registered'
          AND NOT EXISTS (SELECT 1 FROM sms_suppressions s WHERE s.phone = c.phone)
     ) AS eligible`,
    [normalized],
  );
  return Boolean(row?.eligible);
}

/**
 * Records an explicit opt-in (website form, inbound keyword or import with
 * documented permission). Approval is required before any promotional send.
 */
export async function upsertContact(input: {
  phone: string;
  displayName?: string;
  source?: string;
  consent?: boolean;
  approve?: boolean;
}) {
  const validation = validatePhone(input.phone);
  if (!validation.valid) {
    throw new ApiError(
      422,
      validation.reason === 'unsupported'
        ? 'That number is not a supported Nigerian mobile number.'
        : 'Enter a valid Nigerian mobile number.',
    );
  }
  const now = isoNow();
  const existing = await one<ContactRow>('SELECT * FROM sms_contacts WHERE phone = ?', [validation.phone]);
  const consent = input.consent !== false;
  const consentStatus: ContactStatus = consent ? 'subscribed' : 'unsubscribed';

  if (existing) {
    // An update must not silently revoke an existing approval. Approval is
    // only raised by an explicit approve flag and is dropped when consent is
    // withdrawn.
    let approval: ApprovalStatus = existing.approval_status;
    if (!consent) approval = 'pending';
    else if (input.approve === true) approval = 'approved';
    const approvedAt =
      approval === 'approved' ? existing.approved_at || now : null;
    await run(
      `UPDATE sms_contacts SET
         display_name = ?, consent_status = ?, consent_source = ?, consent_at = ?,
         subscribed_at = ?, unsubscribed_at = ?, approval_status = ?, approved_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        String(input.displayName || '').slice(0, 120) || existing.display_name,
        consentStatus,
        String(input.source || 'manual').slice(0, 60),
        now,
        consent ? existing.subscribed_at || now : existing.subscribed_at,
        consent ? null : now,
        approval,
        approvedAt,
        now,
        existing.id,
      ],
    );
    if (!consent) {
      await run(
        `INSERT OR IGNORE INTO sms_suppressions (phone, reason, source, note, created_at, updated_at)
         VALUES (?, 'stop', ?, '', ?, ?)`,
        [validation.phone, String(input.source || 'manual').slice(0, 60), now, now],
      );
    }
    const updated = await one<ContactRow>('SELECT * FROM sms_contacts WHERE id = ?', [existing.id]);
    return serializeContact((updated || existing) as ContactRow, { reveal: true });
  }

  const id = newId();
  const approval: ApprovalStatus = consent && input.approve === true ? 'approved' : 'pending';
  await run(
    `INSERT INTO sms_contacts
      (id, phone, display_name, consent_status, consent_source, consent_at,
       subscribed_at, unsubscribed_at, approval_status, approved_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      validation.phone,
      String(input.displayName || '').slice(0, 120),
      consentStatus,
      String(input.source || 'manual').slice(0, 60),
      now,
      consent ? now : null,
      consent ? null : now,
      approval,
      approval === 'approved' ? now : null,
      now,
      now,
    ],
  );
  if (!consent) {
    await run(
      `INSERT OR IGNORE INTO sms_suppressions (phone, reason, source, note, created_at, updated_at)
       VALUES (?, 'stop', ?, '', ?, ?)`,
      [validation.phone, String(input.source || 'manual').slice(0, 60), now, now],
    );
  }
  const created = await one<ContactRow>('SELECT * FROM sms_contacts WHERE id = ?', [id]);
  return serializeContact(created as ContactRow, { reveal: true });
}

/** STOP always wins, even for a number that is not yet in the directory. */
export async function suppressPhone(phone: string, input: { reason?: 'stop' | 'dnd' | 'complaint' | 'manual'; source?: string } = {}) {
  const normalized = normalizePhone(phone);
  if (!normalized) throw new ApiError(422, 'Enter a valid Nigerian mobile number.');
  const now = isoNow();
  const reason = input.reason || 'stop';
  await run(
    `INSERT INTO sms_suppressions (phone, reason, source, note, created_at, updated_at)
     VALUES (?, ?, ?, '', ?, ?)
     ON CONFLICT(phone) DO UPDATE SET reason = excluded.reason, source = excluded.source,
       updated_at = excluded.updated_at`,
    [normalized, reason, String(input.source || 'manual').slice(0, 60), now, now],
  );
  await run(
    `UPDATE sms_contacts SET consent_status = 'unsubscribed', unsubscribed_at = ?, updated_at = ?
      WHERE phone = ?`,
    [now, now, normalized],
  );
  return { phone: normalized, suppressed: true };
}

export async function markDnd(phone: string, status: DndStatus) {
  const normalized = normalizePhone(phone);
  if (!normalized) throw new ApiError(422, 'Enter a valid Nigerian mobile number.');
  const now = isoNow();
  await run(
    `UPDATE sms_contacts SET dnd_status = ?, dnd_checked_at = ?, updated_at = ? WHERE phone = ?`,
    [status, now, now, normalized],
  );
  if (status === 'registered') {
    await run(
      `INSERT OR IGNORE INTO sms_suppressions (phone, reason, source, note, created_at, updated_at)
       VALUES (?, 'dnd', 'dnd_check', '', ?, ?)`,
      [normalized, now, now],
    );
  }
  return { phone: normalized, dndStatus: status };
}

export async function setApproval(phone: string, approve: boolean) {
  const normalized = normalizePhone(phone);
  if (!normalized) throw new ApiError(422, 'Enter a valid Nigerian mobile number.');
  const now = isoNow();
  await run(
    `UPDATE sms_contacts SET approval_status = ?, approved_at = ?, updated_at = ? WHERE phone = ?`,
    [approve ? 'approved' : 'rejected', approve ? now : null, now, normalized],
  );
  return { phone: normalized, approvalStatus: approve ? 'approved' : 'rejected' };
}

export async function listContacts(input: {
  search?: string;
  status?: string;
  approval?: string;
  page?: number;
  pageSize?: number;
  /** Owner-only directory views may receive the raw number for actions. */
  reveal?: boolean;
} = {}) {
  const conditions: string[] = [];
  const args: Array<string | number> = [];
  const statuses = new Set(['subscribed', 'pending', 'unsubscribed']);
  const approvals = new Set(['approved', 'pending', 'rejected']);

  if (statuses.has(String(input.status))) {
    conditions.push('consent_status = ?');
    args.push(String(input.status));
  }
  if (approvals.has(String(input.approval))) {
    conditions.push('approval_status = ?');
    args.push(String(input.approval));
  }
  const search = String(input.search || '').trim();
  if (search) {
    const digits = search.replace(/\D/g, '');
    const normalized = digits ? normalizePhone(digits) : null;
    conditions.push('(phone LIKE ? OR display_name LIKE ?)');
    args.push(normalized ? `%${normalized.slice(3)}%` : `%${search}%`, `%${search}%`);
  }

  const pageSize = Math.min(100, Math.max(1, Math.trunc(input.pageSize || 25)));
  const page = Math.max(1, Math.trunc(input.page || 1));
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await all<ContactRow>(
    `SELECT * FROM sms_contacts ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize],
  );
  const total = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM sms_contacts ${where}`,
    args,
  );
  return {
    items: rows.map((row) => serializeContact(row, { reveal: input.reveal === true })),
    page,
    pageSize,
    total: Number(total?.total) || 0,
    hasMore: page * pageSize < (Number(total?.total) || 0),
  };
}

export async function contactCounts() {
  const row = await one<{
    total: number;
    subscribed: number;
    pending: number;
    unsubscribed: number;
    approved: number;
    eligible: number;
    dnd: number;
  }>(
    `SELECT
       COUNT(*) AS total,
       COALESCE(SUM(CASE WHEN consent_status = 'subscribed' THEN 1 ELSE 0 END), 0) AS subscribed,
       COALESCE(SUM(CASE WHEN consent_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
       COALESCE(SUM(CASE WHEN consent_status = 'unsubscribed' THEN 1 ELSE 0 END), 0) AS unsubscribed,
       COALESCE(SUM(CASE WHEN approval_status = 'approved' THEN 1 ELSE 0 END), 0) AS approved,
       COALESCE(SUM(CASE WHEN consent_status <> 'unsubscribed' AND approval_status <> 'rejected'
         AND dnd_status <> 'registered' THEN 1 ELSE 0 END), 0) AS eligible,
       COALESCE(SUM(CASE WHEN dnd_status = 'registered' THEN 1 ELSE 0 END), 0) AS dnd
     FROM sms_contacts`,
  );
  const suppressed = await one<{ total: number }>('SELECT COUNT(*) AS total FROM sms_suppressions');
  return {
    total: Number(row?.total) || 0,
    subscribed: Number(row?.subscribed) || 0,
    pending: Number(row?.pending) || 0,
    unsubscribed: Number(row?.unsubscribed) || 0,
    approved: Number(row?.approved) || 0,
    eligible: Number(row?.eligible) || 0,
    dnd: Number(row?.dnd) || 0,
    suppressed: Number(suppressed?.total) || 0,
  };
}

/**
 * Number of contacts that can receive a campaign right now. Applies the same
 * consent, DND, spacing and frequency rules as the queue.
 */
export async function countEligibleContacts(advertisementId?: string) {
  const settings = await getSmsSettings();
  const now = new Date();
  const weekCutoff = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const dayCutoff = new Date(now.getTime() - 86_400_000).toISOString();
  const spacingCutoff = new Date(now.getTime() - settings.minSpacingHours * 3_600_000).toISOString();
  const args: Array<string | number> = [spacingCutoff, dayCutoff, settings.dailyAdLimit, weekCutoff, settings.weeklyAdLimit];
  let advertisementClause = '';
  if (advertisementId) {
    advertisementClause = `AND NOT EXISTS (
      SELECT 1 FROM sms_messages mine WHERE mine.phone = c.phone AND mine.advertisement_id = ?
    )`;
    args.push(advertisementId);
  }
  // Consent and approval are owner-controlled settings. STOP, DND and the
  // frequency limits below are never optional.
  const consentClause = settings.requireConsent
    ? "c.consent_status = 'subscribed'"
    : "c.consent_status <> 'unsubscribed'";
  const approvalClause = settings.requireApproval
    ? "c.approval_status = 'approved'"
    : "c.approval_status <> 'rejected'";
  const row = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM sms_contacts c
      WHERE ${consentClause}
        AND ${approvalClause}
        AND c.dnd_status <> 'registered'
        AND c.phone LIKE '234%'
        AND LENGTH(c.phone) = 13
        AND NOT EXISTS (SELECT 1 FROM sms_suppressions s WHERE s.phone = c.phone)
        AND NOT EXISTS (
          SELECT 1 FROM sms_messages recent
           WHERE recent.phone = c.phone
             AND recent.status IN ('submitted','accepted','delivered')
             AND recent.submitted_at >= ?
        )
        AND (? <= 0 OR (
          SELECT COUNT(*) FROM sms_messages today
           WHERE today.phone = c.phone
             AND today.status IN ('submitted','accepted','delivered')
             AND today.submitted_at >= ?
        ) < ?)
        AND (
          SELECT COUNT(*) FROM sms_messages week
           WHERE week.phone = c.phone
             AND week.status IN ('submitted','accepted','delivered')
             AND week.submitted_at >= ?
        ) < ?
        ${advertisementClause}`,
    args,
  );
  return Number(row?.total) || 0;
}

export async function contactStatusSummary() {
  const counts = await contactCounts();
  return {
    ...counts,
    eligibleNow: await countEligibleContacts(),
  };
}
