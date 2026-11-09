import 'server-only';

import { one, run } from '@/lib/db/client';

export type SmsSettings = {
  senderId: string;
  costPerPageKobo: number;
  dailySendLimit: number;
  hourlySendLimit: number;
  batchSize: number;
  maxAttempts: number;
  minSpacingHours: number;
  dailyAdLimit: number;
  weeklyAdLimit: number;
  /** When false, existing numbers are eligible without a recorded opt-in. */
  requireConsent: boolean;
  /** When false, owner approval is not required before sending. */
  requireApproval: boolean;
  /** How many numbers one audience phone group holds. */
  audienceGroupSize: number;
  updatedAt: string;
};

type SmsSettingsRow = {
  sender_id: string;
  cost_per_page_kobo: number;
  daily_send_limit: number;
  hourly_send_limit: number;
  batch_size: number;
  max_attempts: number;
  min_spacing_hours: number;
  daily_ad_limit: number;
  weekly_ad_limit: number;
  require_consent: number;
  require_approval: number;
  audience_group_size: number;
  updated_at: string;
};

/** The approved sender ID comes from the environment when configured. */
export function resolveSenderId(setting: string) {
  return (process.env.BULKSMS_SENDER_ID || setting || '').trim().slice(0, 11);
}

export async function getSmsSettings(): Promise<SmsSettings> {
  const row = await one<SmsSettingsRow>("SELECT * FROM sms_settings WHERE id = 'default'");
  if (!row) {
    return {
      senderId: resolveSenderId(''),
      costPerPageKobo: 649,
      // 100 recipients per batch, one batch per minute, is 6,000 an hour.
      // These ceilings are the platform guard against provider overrun, not a
      // delivery schedule, so they must not throttle the normal cadence.
      dailySendLimit: 100_000,
      hourlySendLimit: 6_000,
      batchSize: 25,
      maxAttempts: 3,
      minSpacingHours: 48,
      dailyAdLimit: 1,
      weeklyAdLimit: 3,
      requireConsent: false,
      requireApproval: false,
      audienceGroupSize: 10,
      updatedAt: '',
    };
  }
  return {
    senderId: resolveSenderId(row.sender_id),
    costPerPageKobo: Math.max(1, Number(row.cost_per_page_kobo) || 649),
    dailySendLimit: Math.max(1, Number(row.daily_send_limit) || 1000),
    hourlySendLimit: Math.max(1, Number(row.hourly_send_limit) || 300),
    batchSize: Math.min(200, Math.max(1, Number(row.batch_size) || 25)),
    maxAttempts: Math.min(10, Math.max(1, Number(row.max_attempts) || 3)),
    // Two days is a hard floor: no number may receive another advertisement
    // inside 48 hours, whatever a stored setting or admin edit asks for.
    minSpacingHours: Math.max(48, Number(row.min_spacing_hours) || 48),
    dailyAdLimit: Math.min(10, Math.max(0, Number(row.daily_ad_limit) || 0)),
    weeklyAdLimit: Math.min(20, Math.max(1, Number(row.weekly_ad_limit) || 3)),
    requireConsent: Number(row.require_consent) === 1,
    requireApproval: Number(row.require_approval) === 1,
    audienceGroupSize: Math.min(200, Math.max(1, Number(row.audience_group_size) || 10)),
    updatedAt: row.updated_at || '',
  };
}

/** Owner-only operational update. Secrets are never stored here. */
export async function updateSmsSettings(input: Partial<Omit<SmsSettings, 'updatedAt'>>) {
  const current = await getSmsSettings();
  const next = { ...current, ...input };
  await run(
    `UPDATE sms_settings SET
       sender_id = ?, cost_per_page_kobo = ?, daily_send_limit = ?, hourly_send_limit = ?,
       batch_size = ?, max_attempts = ?, min_spacing_hours = ?, daily_ad_limit = ?,
       weekly_ad_limit = ?, require_consent = ?, require_approval = ?,
       audience_group_size = ?, updated_at = ?
     WHERE id = 'default'`,
    [
      next.senderId.slice(0, 11),
      Math.round(next.costPerPageKobo),
      Math.round(next.dailySendLimit),
      Math.round(next.hourlySendLimit),
      Math.round(next.batchSize),
      Math.round(next.maxAttempts),
      Math.max(48, Math.round(next.minSpacingHours)),
      Math.round(next.dailyAdLimit),
      Math.round(next.weeklyAdLimit),
      next.requireConsent ? 1 : 0,
      next.requireApproval ? 1 : 0,
      Math.min(200, Math.max(1, Math.round(next.audienceGroupSize) || 10)),
      new Date().toISOString(),
    ],
  );
  return getSmsSettings();
}
