import 'server-only';

import { isoNow, one, run } from '@/lib/db/client';

export type WhatsAppSettings = {
  autoApprove: boolean;
  dailyAdLimit: number;
  weeklyAdLimit: number;
  batchSize: number;
  minSpacingHours: number;
  hourlySendLimit: number;
  dailySendLimit: number;
  updatedAt: string;
};

type SettingsRow = {
  id: string;
  auto_approve: number;
  daily_ad_limit: number;
  weekly_ad_limit: number;
  batch_size: number;
  min_spacing_hours: number | null;
  hourly_send_limit: number | null;
  daily_send_limit: number | null;
  updated_at: string;
};

const DEFAULTS: WhatsAppSettings = {
  // New deployments start conservative: a human approves the first requests.
  autoApprove: false,
  dailyAdLimit: 1,
  weeklyAdLimit: 3,
  batchSize: 20,
  // No recipient is messaged twice inside this rolling window, and the global
  // ceilings cap bursts across all campaigns and package tiers.
  minSpacingHours: 48,
  hourlySendLimit: 40,
  dailySendLimit: 600,
  updatedAt: '1970-01-01T00:00:00.000Z',
};

function serialize(row: SettingsRow | null): WhatsAppSettings {
  if (!row) return { ...DEFAULTS };
  return {
    autoApprove: Boolean(row.auto_approve),
    dailyAdLimit: Number(row.daily_ad_limit),
    weeklyAdLimit: Number(row.weekly_ad_limit),
    batchSize: Number(row.batch_size),
    minSpacingHours: Number(row.min_spacing_hours ?? DEFAULTS.minSpacingHours),
    hourlySendLimit: Number(row.hourly_send_limit ?? DEFAULTS.hourlySendLimit),
    dailySendLimit: Number(row.daily_send_limit ?? DEFAULTS.dailySendLimit),
    updatedAt: row.updated_at,
  };
}

export async function getWhatsAppSettings(): Promise<WhatsAppSettings> {
  const row = await one<SettingsRow>("SELECT * FROM whatsapp_settings WHERE id = 'default'");
  if (row) return serialize(row);
  const now = isoNow();
  await run(
    `INSERT OR IGNORE INTO whatsapp_settings
      (id, auto_approve, daily_ad_limit, weekly_ad_limit, batch_size,
       min_spacing_hours, hourly_send_limit, daily_send_limit, updated_at)
     VALUES ('default', 0, 1, 3, 20, 48, 40, 600, ?)`,
    [now],
  );
  return { ...DEFAULTS, updatedAt: now };
}

function clamp(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export async function updateWhatsAppSettings(
  input: Partial<
    Pick<
      WhatsAppSettings,
      | 'autoApprove'
      | 'dailyAdLimit'
      | 'weeklyAdLimit'
      | 'batchSize'
      | 'minSpacingHours'
      | 'hourlySendLimit'
      | 'dailySendLimit'
    >
  >,
) {
  const current = await getWhatsAppSettings();
  const next = {
    autoApprove: input.autoApprove === undefined ? current.autoApprove : Boolean(input.autoApprove),
    // 0 disables the daily cap deliberately; weekly remains a hard safe bound.
    dailyAdLimit:
      input.dailyAdLimit === undefined
        ? current.dailyAdLimit
        : clamp(Number(input.dailyAdLimit), 0, 10, current.dailyAdLimit),
    weeklyAdLimit:
      input.weeklyAdLimit === undefined
        ? current.weeklyAdLimit
        : clamp(Number(input.weeklyAdLimit), 1, 20, current.weeklyAdLimit),
    batchSize:
      input.batchSize === undefined
        ? current.batchSize
        : clamp(Number(input.batchSize), 1, 100, current.batchSize),
    minSpacingHours:
      input.minSpacingHours === undefined
        ? current.minSpacingHours
        : clamp(Number(input.minSpacingHours), 1, 168, current.minSpacingHours),
    hourlySendLimit:
      input.hourlySendLimit === undefined
        ? current.hourlySendLimit
        : clamp(Number(input.hourlySendLimit), 5, 300, current.hourlySendLimit),
    dailySendLimit:
      input.dailySendLimit === undefined
        ? current.dailySendLimit
        : clamp(Number(input.dailySendLimit), 50, 2000, current.dailySendLimit),
  };
  const now = isoNow();
  await run(
    `UPDATE whatsapp_settings
        SET auto_approve = ?, daily_ad_limit = ?, weekly_ad_limit = ?, batch_size = ?,
            min_spacing_hours = ?, hourly_send_limit = ?, daily_send_limit = ?, updated_at = ?
      WHERE id = 'default'`,
    [
      next.autoApprove ? 1 : 0,
      next.dailyAdLimit,
      next.weeklyAdLimit,
      next.batchSize,
      next.minSpacingHours,
      next.hourlySendLimit,
      next.dailySendLimit,
      now,
    ],
  );
  return { ...next, updatedAt: now };
}
