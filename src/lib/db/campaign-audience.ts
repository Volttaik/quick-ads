import 'server-only';

import type { InStatement } from '@libsql/client';
import { all, batch, isoNow, newId, one } from '@/lib/db/client';
import { utcDayStart } from '@/lib/db/campaigns';
import { countEligibleContacts } from '@/lib/db/contacts';
import { eligiblePersonalContactCount, eligiblePersonalContacts } from '@/lib/db/personal-contacts';
import { getSmsSettings, type SmsSettings } from '@/lib/db/sms-settings';
import { ensureAudienceGroups } from '@/lib/db/audience-groups';

/**
 * Campaign audience planning.
 *
 * The advertiser's own imported contacts come first, in import order, then the
 * shared Quick Ads network fills whatever is left of the purchased quantity.
 * The result is written to campaign_recipients before any message is queued, so
 * the selection is stable, auditable and impossible to duplicate.
 */

export type AudienceBreakdown = {
  /** Purchased recipient quantity. */
  quantity: number;
  /** How many of that quantity the advertiser's own contacts cover. */
  personal: number;
  /** How many must come from the shared network. */
  network: number;
  /** personal + network, never above quantity. */
  total: number;
  /** eligible personal contacts the advertiser has in total. */
  personalAvailable: number;
  /** eligible shared-network recipients available right now. */
  networkAvailable: number;
  /** quantity - total, when the reachable audience is smaller than the package. */
  shortfall: number;
};

type CampaignRef = {
  submission_id: string;
  advertisement_id: string;
  owner_id: string;
  target_reach: number;
};

type Candidate = { id: string; phone: string };

function chunk<T>(items: readonly T[], size: number): T[][] {
  const output: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    output.push(items.slice(index, index + size));
  }
  return output;
}

/**
 * A preview of how the purchased quantity will be filled. This drives the
 * breakdown shown before checkout; it never exposes a phone number.
 */
export async function campaignAudience(input: {
  ownerId: string;
  quantity: number;
  submissionId?: string;
}): Promise<AudienceBreakdown> {
  const quantity = Math.max(0, Math.trunc(input.quantity));
  const [personalAvailable, networkAvailable] = await Promise.all([
    eligiblePersonalContactCount(input.ownerId),
    countEligibleContacts(),
  ]);
  const personal = Math.min(quantity, personalAvailable);
  const network = Math.min(Math.max(0, quantity - personal), networkAvailable);
  const total = personal + network;
  return {
    quantity,
    personal,
    network,
    total,
    personalAvailable,
    networkAvailable,
    shortfall: Math.max(0, quantity - total),
  };
}

/** Recipient counts already stored for a campaign, by source. */
export async function plannedRecipientCounts(submissionId: string) {
  const rows = await all<{ source: string; total: number }>(
    `SELECT source, COUNT(*) AS total FROM campaign_recipients
      WHERE submission_id = ? GROUP BY source`,
    [submissionId],
  );
  const bySource = new Map(rows.map((row) => [row.source, Number(row.total) || 0]));
  return {
    personal: bySource.get('personal') || 0,
    network: bySource.get('network') || 0,
    total: (bySource.get('personal') || 0) + (bySource.get('network') || 0),
  };
}

/**
 * Fills the campaign's stored recipient selection up to the purchased quantity:
 * eligible personal contacts first, then network recipients chosen through the
 * phone-group rotation. Safe to call repeatedly; it only ever adds rows.
 */
export async function planCampaignRecipients(input: {
  campaign: CampaignRef;
  /** Allow planning a few extra rows to backfill recipients who became ineligible. */
  extra?: number;
}): Promise<{ planned: number; personal: number; network: number }> {
  const { campaign } = input;
  const target =
    Math.max(0, Math.trunc(Number(campaign.target_reach) || 0)) + Math.max(0, Math.trunc(input.extra || 0));
  if (!target) return { planned: 0, personal: 0, network: 0 };

  const settings = await getSmsSettings();
  const current = await plannedRecipientCounts(campaign.submission_id);
  if (current.total >= target) return { planned: 0, personal: 0, network: 0 };

  const now = isoNow();
  let needed = target - current.total;
  let plannedPersonal = 0;
  let plannedNetwork = 0;

  const personal = await eligiblePersonalContacts(campaign.owner_id, needed, {
    excludeSubmissionId: campaign.submission_id,
  });
  if (personal.length) {
    const statements: InStatement[] = personal.map((contact, index) => ({
      sql: `INSERT OR IGNORE INTO campaign_recipients
              (id, submission_id, advertisement_id, owner_id, phone, source, contact_id, position, created_at)
            VALUES (?, ?, ?, ?, ?, 'personal', ?, ?, ?)`,
      args: [
        newId(),
        campaign.submission_id,
        campaign.advertisement_id,
        campaign.owner_id,
        contact.phone,
        contact.id,
        current.total + index,
        now,
      ],
    }));
    for (const part of chunk(statements, 150)) await batch(part);
    plannedPersonal = personal.length;
    needed -= personal.length;
  }

  if (needed > 0) {
    const network = await networkCandidates(campaign, needed, settings);
    if (network.length) {
      const offset = current.total + plannedPersonal;
      const statements: InStatement[] = network.map((contact, index) => ({
        sql: `INSERT OR IGNORE INTO campaign_recipients
                (id, submission_id, advertisement_id, owner_id, phone, source, contact_id, position, created_at)
              VALUES (?, ?, ?, ?, ?, 'network', ?, ?, ?)`,
        args: [
          newId(),
          campaign.submission_id,
          campaign.advertisement_id,
          campaign.owner_id,
          contact.phone,
          contact.id,
          offset + index,
          now,
        ],
      }));
      for (const part of chunk(statements, 150)) await batch(part);
      plannedNetwork = network.length;
    }
  }

  return { planned: plannedPersonal + plannedNetwork, personal: plannedPersonal, network: plannedNetwork };
}

/** Network candidates in phone-group rotation order, excluding planned numbers. */
async function networkCandidates(campaign: CampaignRef, limit: number, settings: SmsSettings) {
  await ensureAudienceGroups(settings);
  const now = new Date();
  const spacingCutoff = new Date(now.getTime() - settings.minSpacingHours * 3_600_000).toISOString();
  const todayCutoff = utcDayStart(now).toISOString();
  const weekCutoff = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const consentClause = settings.requireConsent
    ? "c.consent_status = 'subscribed'"
    : "c.consent_status <> 'unsubscribed'";
  const approvalClause = settings.requireApproval
    ? "c.approval_status = 'approved'"
    : "c.approval_status <> 'rejected'";

  return all<Candidate>(
    `SELECT c.id, c.phone
       FROM sms_contacts c
       LEFT JOIN sms_audience_group_members gm ON gm.contact_id = c.id
       LEFT JOIN sms_audience_groups g ON g.id = gm.group_id
      WHERE ${consentClause}
        AND ${approvalClause}
        AND c.dnd_status <> 'registered'
        -- Deliverable Nigerian mobile only (234 + 10 digits). A stored foreign
        -- number can never be delivered by this gateway, so selecting it would
        -- spend a paid slot on a guaranteed failure.
        AND c.phone LIKE '234%'
        AND LENGTH(c.phone) = 13
        AND NOT EXISTS (SELECT 1 FROM sms_suppressions s WHERE s.phone = c.phone)
        AND NOT EXISTS (
          SELECT 1 FROM campaign_recipients cr
           WHERE cr.submission_id = ? AND cr.phone = c.phone
        )
        -- A number already promised to another campaign that is still running
        -- belongs to that campaign. Reserving it here is what stops two live
        -- campaigns from planning the same recipients and then starving one of
        -- them when the first campaign's 48-hour window blocks the second.
        AND NOT EXISTS (
          SELECT 1 FROM campaign_recipients reserved
            JOIN advertisement_submissions reserved_campaign
              ON reserved_campaign.id = reserved.submission_id
           WHERE reserved.phone = c.phone
             AND reserved.submission_id <> ?
             AND reserved_campaign.status IN ('pending', 'processing')
        )
        AND NOT EXISTS (
          SELECT 1 FROM sms_messages inflight
           WHERE inflight.phone = c.phone
             AND inflight.status IN ('queued', 'submitting')
        )
        AND NOT EXISTS (
          SELECT 1 FROM sms_messages recent
           WHERE recent.phone = c.phone
             AND recent.status IN ('submitted','accepted','delivered')
             -- created_at is the fallback so a row whose submitted_at never
             -- landed still blocks the number for the full two days.
             AND COALESCE(recent.submitted_at, recent.created_at) >= ?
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
      ORDER BY COALESCE(g.last_used_at, '') ASC,
               COALESCE(g.ordinal, 2147483647) ASC,
               COALESCE(gm.position, 0) ASC,
               COALESCE(c.last_advertisement_at, '') ASC
      LIMIT ?`,
    [
      campaign.submission_id,
      campaign.submission_id,
      spacingCutoff,
      settings.dailyAdLimit,
      todayCutoff,
      settings.dailyAdLimit,
      weekCutoff,
      settings.weeklyAdLimit,
      Math.max(0, Math.trunc(limit)),
    ],
  );
}

export type PlannedRecipient = {
  id: string;
  phone: string;
  source: 'personal' | 'network';
  group_id: string | null;
};

/**
 * The next recipients from the stored plan that may still be messaged right
 * now. Personal rows come first, and every row is re-checked against STOP, DND,
 * opt-out and the frequency limits at send time.
 */
export async function selectPlannedRecipients(input: {
  submissionId: string;
  limit: number;
  settings: SmsSettings;
}): Promise<PlannedRecipient[]> {
  const limit = Math.max(0, Math.trunc(input.limit));
  if (!limit) return [];
  const { settings } = input;
  const now = new Date();
  const spacingCutoff = new Date(now.getTime() - settings.minSpacingHours * 3_600_000).toISOString();
  const todayCutoff = utcDayStart(now).toISOString();
  const weekCutoff = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const consentClause = settings.requireConsent
    ? "c.consent_status = 'subscribed'"
    : "c.consent_status <> 'unsubscribed'";
  const approvalClause = settings.requireApproval
    ? "c.approval_status = 'approved'"
    : "c.approval_status <> 'rejected'";

  const rows = await all<{ id: string; phone: string; source: 'personal' | 'network'; group_id: string | null }>(
    `SELECT cr.phone,
            cr.contact_id AS id,
            cr.source,
            g.id AS group_id
       FROM campaign_recipients cr
       LEFT JOIN sms_contacts c ON c.id = cr.contact_id AND cr.source = 'network'
       LEFT JOIN sms_audience_group_members gm ON gm.contact_id = c.id
       LEFT JOIN sms_audience_groups g ON g.id = gm.group_id
      WHERE cr.submission_id = ?
        AND cr.phone LIKE '234%'
        AND LENGTH(cr.phone) = 13
        AND NOT EXISTS (
          SELECT 1 FROM sms_messages mine
           WHERE mine.submission_id = cr.submission_id AND mine.phone = cr.phone
        )
        -- A message already queued or submitting to this number belongs to
        -- another campaign that is delivering right now.
        AND NOT EXISTS (
          SELECT 1 FROM sms_messages inflight
           WHERE inflight.phone = cr.phone
             AND inflight.status IN ('queued', 'submitting')
        )
        AND (
          cr.source = 'personal'
          OR (${consentClause} AND ${approvalClause} AND c.dnd_status <> 'registered')
        )
        AND NOT EXISTS (SELECT 1 FROM sms_suppressions s WHERE s.phone = cr.phone)
        AND NOT EXISTS (
          SELECT 1 FROM sms_contacts blocked
           WHERE blocked.phone = cr.phone
             AND (blocked.dnd_status = 'registered' OR blocked.consent_status = 'unsubscribed')
        )
        AND NOT EXISTS (
          SELECT 1 FROM sms_messages recent
           WHERE recent.phone = cr.phone
             AND recent.status IN ('submitted','accepted','delivered')
             AND COALESCE(recent.submitted_at, recent.created_at) >= ?
        )
        AND (? <= 0 OR (
          SELECT COUNT(*) FROM sms_messages today
           WHERE today.phone = cr.phone
             AND today.status IN ('submitted','accepted','delivered')
             AND today.submitted_at >= ?
        ) < ?)
        AND (
          SELECT COUNT(*) FROM sms_messages week
           WHERE week.phone = cr.phone
             AND week.status IN ('submitted','accepted','delivered')
             AND week.submitted_at >= ?
        ) < ?
      ORDER BY CASE cr.source WHEN 'personal' THEN 0 ELSE 1 END,
               COALESCE(g.last_used_at, '') ASC,
               COALESCE(g.ordinal, 2147483647) ASC,
               cr.position ASC
      LIMIT ?`,
    [
      input.submissionId,
      spacingCutoff,
      settings.dailyAdLimit,
      todayCutoff,
      settings.dailyAdLimit,
      weekCutoff,
      settings.weeklyAdLimit,
      limit,
    ],
  );

  return rows.map((row) => ({
    id: row.id,
    phone: row.phone,
    source: row.source === 'personal' ? 'personal' : 'network',
    group_id: row.group_id || null,
  }));
}
