import 'server-only';

import { all, one } from '@/lib/db/client';
import { normalizeAudiencePhone } from '@/lib/db/audience';
import { getWhatsAppSettings } from '@/lib/db/whatsapp-settings';

type RecipientRow = {
  phone: string;
  consent_status: string;
  approval_status: string;
  last_advertisement_at: string | null;
  last_advertisement_id: string | null;
  interests: string | null;
};

type ParticipantRow = {
  phone: string;
  status: string;
  consent_status: string;
  last_advertisement_at: string | null;
  last_advertisement_id: string | null;
  interests: string | null;
};

type SendRow = {
  destination_address: string;
  advertisement_id: string;
  sent_at: string;
  status: string;
};

const SUCCESS_STATUSES = new Set(['sent', 'delivered', 'read']);
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LAGOS_OFFSET_MS = 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

function startOfLagosDay(now: Date) {
  const local = new Date(now.getTime() + LAGOS_OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - LAGOS_OFFSET_MS,
  );
}

/** Shared boundary for reporting the same daily frequency window the bot uses. */
export function lagosDayStart(now: Date = new Date()) {
  return startOfLagosDay(now);
}

function chunks<T>(values: T[], size: number) {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    result.push(values.slice(index, index + size));
  }
  return result;
}

function parseInterests(value: string | null) {
  try {
    const parsed = JSON.parse(value || '[]') as unknown;
    return Array.isArray(parsed)
      ? parsed.map((item) => String(item).trim().toLowerCase()).filter(Boolean).slice(0, 20)
      : [];
  } catch {
    return [];
  }
}

/**
 * Counts the audience that can receive a campaign right now. This is the same
 * consent, approval and frequency gate the bot uses; it is exposed only to the
 * owner dashboard, never as recipient-level customer data.
 */
export async function countEligibleRecipients(advertisementId?: string) {
  const settings = await getWhatsAppSettings();
  const args: Array<string | number> = [];
  let advertisementClause = '';
  if (advertisementId) {
    advertisementClause = `AND NOT EXISTS (
      SELECT 1 FROM advertisement_distributions d
       WHERE d.advertisement_id = ?
         AND d.destination_type = 'recipient'
         AND d.status IN ('sent', 'delivered', 'read')
         AND d.destination_address = w.phone
    )`;
    args.push(advertisementId);
  }
  args.push(
    new Date(Date.now() - settings.minSpacingHours * HOUR_MS).toISOString(),
    settings.dailyAdLimit,
    startOfLagosDay(new Date()).toISOString(),
    settings.dailyAdLimit,
    new Date(Date.now() - WEEK_MS).toISOString(),
    settings.weeklyAdLimit,
  );
  const row = await one<{ total: number }>(
    `SELECT COUNT(*) AS total
       FROM (
         SELECT p.phone AS phone
           FROM whatsapp_participants p
          WHERE p.phone IS NOT NULL
            AND p.status = 'active'
            AND p.consent_status <> 'unsubscribed'
            AND NOT EXISTS (
              SELECT 1 FROM whatsapp_audience a
               WHERE a.phone = p.phone AND a.consent_status = 'unsubscribed'
            )
         UNION
         SELECT a.phone AS phone
           FROM whatsapp_audience a
          WHERE a.consent_status = 'subscribed'
            AND a.approval_status = 'approved'
       ) w
      WHERE 1 = 1
        ${advertisementClause}
        AND NOT EXISTS (
          SELECT 1 FROM advertisement_distributions recent
           WHERE recent.destination_type = 'recipient'
             AND recent.status IN ('sent', 'delivered', 'read')
             AND recent.sent_at >= ?
             AND recent.destination_address = w.phone
        )
        AND (
          ? <= 0 OR (
            SELECT COUNT(*) FROM advertisement_distributions today
             WHERE today.destination_type = 'recipient'
               AND today.status IN ('sent', 'delivered', 'read')
               AND today.sent_at >= ?
               AND today.destination_address = w.phone
          ) < ?
        )
        AND (
          SELECT COUNT(*) FROM advertisement_distributions week
           WHERE week.destination_type = 'recipient'
             AND week.status IN ('sent', 'delivered', 'read')
             AND week.sent_at >= ?
             AND week.destination_address = w.phone
        ) < ?`,
    args,
  );
  return Number(row?.total) || 0;
}

/**
 * The single frequency gate used before any promotional send.
 *
 * Rules (all persisted in delivery records, so a restart cannot reset them):
 *  - no more than `dailyAdLimit` promotional ads in the current Lagos day;
 *  - no more than `weeklyAdLimit` in the rolling seven days;
 *  - at least `minSpacingHours` since the previous private advertisement;
 *  - never the same advertisement twice;
 *  - never a recipient who replied STOP. Active group participants and
 *    approved subscribers are both eligible.
 */
export async function checkRecipientEligibility(input: {
  advertisementId: string;
  phones: string[];
}) {
  const settings = await getWhatsAppSettings();
  const phones = [...new Set(input.phones.map(normalizeAudiencePhone).filter(Boolean))].slice(0, 5000);
  if (!phones.length) {
    return {
      settings,
      eligible: [] as string[],
      excluded: { ineligible: 0, daily: 0, weekly: 0, spacing: 0, alreadyReceived: 0 },
      capacity: {
        hourlyLimit: settings.hourlySendLimit,
        hourlyRemaining: settings.hourlySendLimit,
        dailyLimit: settings.dailySendLimit,
        dailyRemaining: settings.dailySendLimit,
      },
      profiles: {} as Record<string, { interests: string[]; lastAdvertisementAt: string | null; lastAdvertisementId: string | null }>,
    };
  }

  const recipients: RecipientRow[] = [];
  const participants: ParticipantRow[] = [];
  for (const group of chunks(phones, 400)) {
    const placeholders = group.map(() => '?').join(', ');
    const [audienceRows, participantRows] = await Promise.all([
      all<RecipientRow>(
        `SELECT w.phone, w.consent_status, w.approval_status,
                w.last_advertisement_at, w.last_advertisement_id, c.interests
           FROM whatsapp_audience w
           LEFT JOIN whatsapp_conversations c ON c.phone = w.phone
          WHERE w.phone IN (${placeholders})`,
        group,
      ),
      all<ParticipantRow>(
        `SELECT p.phone, p.status, p.consent_status,
                p.last_advertisement_at, p.last_advertisement_id, c.interests
           FROM whatsapp_participants p
           LEFT JOIN whatsapp_conversations c ON c.phone = p.phone
          WHERE p.phone IN (${placeholders})`,
        group,
      ),
    ]);
    recipients.push(...audienceRows);
    participants.push(...participantRows);
  }

  const audienceByPhone = new Map(recipients.map((row) => [row.phone, row]));
  const participantByPhone = new Map(participants.map((row) => [row.phone, row]));

  // Private advertising is open to active group participants with a phone,
  // unless they replied STOP. A subscribed, approved audience member also
  // remains eligible. Group membership is now sufficient; explicit STOP always
  // wins over both paths.
  const eligibleBase = new Set<string>();
  for (const phone of phones) {
    const audience = audienceByPhone.get(phone);
    const participant = participantByPhone.get(phone);
    if (audience?.consent_status === 'unsubscribed') continue;
    const subscribed =
      audience?.consent_status === 'subscribed' && audience.approval_status === 'approved';
    const messageableParticipant =
      Boolean(participant) &&
      participant!.status === 'active' &&
      participant!.consent_status !== 'unsubscribed';
    if (subscribed || messageableParticipant) eligibleBase.add(phone);
  }

  const now = new Date();
  const weekCutoff = new Date(now.getTime() - WEEK_MS).toISOString();
  const todayCutoff = startOfLagosDay(now).toISOString();
  const spacingMs = settings.minSpacingHours * HOUR_MS;

  const sends: SendRow[] = [];
  for (const group of chunks(phones, 300)) {
    const rows = await all<SendRow>(
      `SELECT destination_address, advertisement_id, sent_at, status
         FROM advertisement_distributions
        WHERE destination_type = 'recipient'
          AND sent_at >= ?
          AND destination_address IN (${group.map(() => '?').join(', ')})`,
      [weekCutoff, ...group],
    );
    sends.push(...rows);
  }

  const perPhone = new Map<
    string,
    { week: number; today: number; lastSentAt: number; advertisementIds: Set<string> }
  >();
  for (const send of sends) {
    if (!SUCCESS_STATUSES.has(send.status)) continue;
    const entry = perPhone.get(send.destination_address) || {
      week: 0,
      today: 0,
      lastSentAt: 0,
      advertisementIds: new Set<string>(),
    };
    entry.week += 1;
    entry.lastSentAt = Math.max(entry.lastSentAt, Date.parse(send.sent_at) || 0);
    if (send.sent_at >= todayCutoff) entry.today += 1;
    entry.advertisementIds.add(send.advertisement_id);
    perPhone.set(send.destination_address, entry);
  }

  const eligible: string[] = [];
  const excluded = { ineligible: 0, daily: 0, weekly: 0, spacing: 0, alreadyReceived: 0 };
  const profiles: Record<
    string,
    { interests: string[]; lastAdvertisementAt: string | null; lastAdvertisementId: string | null }
  > = {};
  for (const phone of phones) {
    const audience = audienceByPhone.get(phone);
    const participant = participantByPhone.get(phone);
    profiles[phone] = {
      interests: parseInterests(audience?.interests ?? participant?.interests ?? null),
      lastAdvertisementAt:
        participant?.last_advertisement_at || audience?.last_advertisement_at || null,
      lastAdvertisementId:
        participant?.last_advertisement_id || audience?.last_advertisement_id || null,
    };
  }
  for (const phone of phones) {
    if (!eligibleBase.has(phone)) {
      excluded.ineligible += 1;
      continue;
    }
    const history = perPhone.get(phone);
    if (history?.advertisementIds.has(input.advertisementId)) {
      excluded.alreadyReceived += 1;
      continue;
    }
    if (history && now.getTime() - history.lastSentAt < spacingMs) {
      excluded.spacing += 1;
      continue;
    }
    if (settings.dailyAdLimit > 0 && (history?.today || 0) >= settings.dailyAdLimit) {
      excluded.daily += 1;
      continue;
    }
    if ((history?.week || 0) >= settings.weeklyAdLimit) {
      excluded.weekly += 1;
      continue;
    }
    eligible.push(phone);
  }

  // Global ceilings apply to every campaign and package tier, so a large
  // campaign cannot turn its per-recipient allowance into a burst. Counts come
  // from delivery records, so a service restart cannot reset them.
  const [hourlyRow, dailyRow] = await Promise.all([
    one<{ total: number }>(
      `SELECT COUNT(*) AS total FROM advertisement_distributions
        WHERE destination_type = 'recipient'
          AND status IN ('sent', 'delivered', 'read')
          AND sent_at >= ?`,
      [new Date(now.getTime() - HOUR_MS).toISOString()],
    ),
    one<{ total: number }>(
      `SELECT COUNT(*) AS total FROM advertisement_distributions
        WHERE destination_type = 'recipient'
          AND status IN ('sent', 'delivered', 'read')
          AND sent_at >= ?`,
      [todayCutoff],
    ),
  ]);
  const capacity = {
    hourlyLimit: settings.hourlySendLimit,
    hourlyRemaining: Math.max(0, settings.hourlySendLimit - (Number(hourlyRow?.total) || 0)),
    dailyLimit: settings.dailySendLimit,
    dailyRemaining: Math.max(0, settings.dailySendLimit - (Number(dailyRow?.total) || 0)),
  };

  return { settings, eligible, excluded, capacity, profiles };
}
