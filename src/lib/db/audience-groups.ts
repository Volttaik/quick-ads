import 'server-only';

import type { InStatement } from '@libsql/client';
import { all, batch, isoNow, newId, one } from '@/lib/db/client';
import type { SmsSettings } from '@/lib/db/sms-settings';

/**
 * Audience phone groups.
 *
 * The whole eligible roster is chunked into fixed-size groups (ten numbers by
 * default). Campaigns draw from the groups that have been idle longest, so a
 * thousand-message campaign touches a hundred different groups of ten instead
 * of hammering the same numbers, and two campaigns running at once never
 * concentrate on one slice of the audience.
 *
 * Groups are derived data. Rebuilding them never changes a contact, a consent
 * state or a delivery record.
 */

export const DEFAULT_AUDIENCE_GROUP_SIZE = 10;
export const MAX_AUDIENCE_GROUP_SIZE = 200;

export type AudienceGroupStats = {
  /** Number of groups currently built. */
  groups: number;
  /** Numbers spread across those groups. */
  members: number;
  /** Group size the current build was made with (0 when empty). */
  size: number;
  /** Most recent use of any group, ISO timestamp, or null. */
  lastUsedAt: string | null;
};

type GateSettings = Pick<SmsSettings, 'requireConsent' | 'requireApproval'>;

export function normalizeAudienceGroupSize(value: unknown) {
  const size = Math.trunc(Number(value));
  if (!Number.isFinite(size) || size <= 0) return DEFAULT_AUDIENCE_GROUP_SIZE;
  return Math.min(MAX_AUDIENCE_GROUP_SIZE, Math.max(1, size));
}

/**
 * The same gates the dispatcher applies. Keeping the two in sync is what makes
 * a group an accurate map of who can actually be messaged.
 */
function eligibleWhere(settings: GateSettings) {
  const consent = settings.requireConsent
    ? "c.consent_status = 'subscribed'"
    : "c.consent_status <> 'unsubscribed'";
  const approval = settings.requireApproval
    ? "c.approval_status = 'approved'"
    : "c.approval_status <> 'rejected'";
  return `${consent}
      AND ${approval}
      AND c.dnd_status <> 'registered'
      AND NOT EXISTS (SELECT 1 FROM sms_suppressions s WHERE s.phone = c.phone)`;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const output: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    output.push(items.slice(index, index + size));
  }
  return output;
}

export async function audienceGroupStats(): Promise<AudienceGroupStats> {
  const row = await one<{ groups: number; members: number; size: number; last_used_at: string | null }>(
    `SELECT COUNT(*) AS groups,
            COALESCE(SUM(member_count), 0) AS members,
            COALESCE(MAX(group_size), 0) AS size,
            MAX(last_used_at) AS last_used_at
       FROM sms_audience_groups`,
  );
  return {
    groups: Number(row?.groups) || 0,
    members: Number(row?.members) || 0,
    size: Number(row?.size) || 0,
    lastUsedAt: row?.last_used_at ?? null,
  };
}

export async function eligibleContactCount(settings: GateSettings) {
  const row = await one<{ total: number }>(
    `SELECT COUNT(*) AS total FROM sms_contacts c WHERE ${eligibleWhere(settings)}`,
  );
  return Number(row?.total) || 0;
}

/**
 * Rebuilds every group from the current roster. Members are ordered by when
 * they were added, so a rebuild is deterministic and groups stay comparable
 * between builds.
 */
export async function refreshAudienceGroups(input: GateSettings & { size?: number }) {
  const size = normalizeAudienceGroupSize(input.size);
  const roster = await all<{ id: string; phone: string }>(
    `SELECT c.id, c.phone FROM sms_contacts c
      WHERE ${eligibleWhere(input)}
      ORDER BY COALESCE(c.created_at, ''), c.id`,
  );

  const now = isoNow();
  const statements: InStatement[] = [
    { sql: 'DELETE FROM sms_audience_group_members', args: [] },
    { sql: 'DELETE FROM sms_audience_groups', args: [] },
  ];

  chunk(roster, size).forEach((members, index) => {
    const groupId = newId();
    const ordinal = index + 1;
    statements.push({
      sql: `INSERT INTO sms_audience_groups
              (id, ordinal, name, member_count, group_size, last_used_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
      args: [groupId, ordinal, `Group ${String(ordinal).padStart(3, '0')}`, members.length, size, now, now],
    });
    members.forEach((contact, position) => {
      statements.push({
        sql: `INSERT INTO sms_audience_group_members (group_id, contact_id, phone, position, created_at)
              VALUES (?, ?, ?, ?, ?)`,
        args: [groupId, contact.id, contact.phone, position, now],
      });
    });
  });

  // Sent in ordered slices: the deletes and all group rows first, then members.
  for (const part of chunk(statements, 200)) {
    await batch(part);
  }
  return audienceGroupStats();
}

/**
 * Makes sure the groups match the roster, rebuilding only when the roster
 * changed, nothing is built yet, or the configured size changed. Cheap enough
 * to call once per dispatcher batch.
 */
export async function ensureAudienceGroups(settings: GateSettings & { audienceGroupSize?: number }) {
  const size = normalizeAudienceGroupSize(settings.audienceGroupSize);
  const stats = await audienceGroupStats();
  const eligible = await eligibleContactCount(settings);
  if (eligible === 0) return stats;
  if (stats.groups > 0 && stats.size === size && stats.members === eligible) return stats;
  return refreshAudienceGroups({ ...settings, size });
}
