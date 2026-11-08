import 'server-only';

import { all, isoNow, one, run } from '@/lib/db/client';

/**
 * BulkSMS group export.
 *
 * The BulkSMS Nigeria public API v2 covers sending, balance, delivery reports,
 * sender IDs and the account — it has no contacts or group endpoints. Groups
 * there are created by importing a file in the dashboard, which also creates
 * the group names found in the file. This builds that import file from the
 * platform's own phone groups, so the provider stays in step with the database.
 */

export type GroupExportSummary = {
  groups: number;
  members: number;
  /** Groups whose membership changed since the last export. */
  pendingGroups: number;
  lastExportedAt: string | null;
};

function csvCell(value: string) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function groupExportSummary(): Promise<GroupExportSummary> {
  const row = await one<{
    groups: number;
    members: number;
    pending: number;
    last_exported_at: string | null;
  }>(
    `SELECT COUNT(*) AS groups,
            COALESCE(SUM(g.member_count), 0) AS members,
            COALESCE(SUM(CASE WHEN g.last_exported_at IS NULL
              OR EXISTS (
                SELECT 1 FROM sms_audience_group_members m
                 WHERE m.group_id = g.id AND m.created_at > g.last_exported_at
              ) THEN 1 ELSE 0 END), 0) AS pending,
            MAX(g.last_exported_at) AS last_exported_at
       FROM sms_audience_groups g`,
  );
  return {
    groups: Number(row?.groups) || 0,
    members: Number(row?.members) || 0,
    pendingGroups: Number(row?.pending) || 0,
    lastExportedAt: row?.last_exported_at ?? null,
  };
}

/**
 * One CSV row per number, carrying its group name. Importing it in the
 * BulkSMS dashboard creates or updates those groups.
 */
export async function buildAudienceGroupCsv() {
  const rows = await all<{ phone: string; display_name: string | null; group_name: string }>(
    `SELECT m.phone, c.display_name, g.name AS group_name
       FROM sms_audience_groups g
       JOIN sms_audience_group_members m ON m.group_id = g.id
       LEFT JOIN sms_contacts c ON c.id = m.contact_id
      ORDER BY g.ordinal ASC, m.position ASC`,
  );
  const lines = ['phone,name,group'];
  const groups = new Set<string>();
  for (const row of rows) {
    groups.add(row.group_name);
    lines.push([row.phone, csvCell(row.display_name || ''), csvCell(row.group_name)].join(','));
  }
  return { csv: `${lines.join('\n')}\n`, groups: groups.size, members: rows.length };
}

/** Records a successful export so pending changes are measured from now. */
export async function markGroupsExported() {
  const now = isoNow();
  await run('UPDATE sms_audience_groups SET last_exported_at = ?', [now]);
  return { exportedAt: now };
}

/** Builds the file and marks the groups as exported in one step. */
export async function exportAudienceGroups() {
  const built = await buildAudienceGroupCsv();
  await markGroupsExported();
  return { ...built, summary: await groupExportSummary() };
}
