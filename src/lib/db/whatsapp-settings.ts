import 'server-only';

import { isoNow, one, run } from '@/lib/db/client';

export type WhatsAppSettings = {
  autoApprove: boolean;
  dailyAdLimit: number;
  weeklyAdLimit: number;
  batchSize: number;
  updatedAt: string;
};

type SettingsRow = {
  id: string;
  auto_approve: number;
  daily_ad_limit: number;
  weekly_ad_limit: number;
  batch_size: number;
  updated_at: string;
};

const DEFAULTS: WhatsAppSettings = {
  // New deployments start conservative: a human approves the first requests.
  autoApprove: false,
  dailyAdLimit: 1,
  weeklyAdLimit: 3,
  batchSize: 20,
  updatedAt: '1970-01-01T00:00:00.000Z',
};

function serialize(row: SettingsRow | null): WhatsAppSettings {
  if (!row) return { ...DEFAULTS };
  return {
    autoApprove: Boolean(row.auto_approve),
    dailyAdLimit: Number(row.daily_ad_limit),
    weeklyAdLimit: Number(row.weekly_ad_limit),
    batchSize: Number(row.batch_size),
    updatedAt: row.updated_at,
  };
}

export async function getWhatsAppSettings(): Promise<WhatsAppSettings> {
  const row = await one<SettingsRow>("SELECT * FROM whatsapp_settings WHERE id = 'default'");
  if (row) return serialize(row);
  const now = isoNow();
  await run(
    `INSERT OR IGNORE INTO whatsapp_settings
      (id, auto_approve, daily_ad_limit, weekly_ad_limit, batch_size, updated_at)
     VALUES ('default', 0, 1, 3, 20, ?)`,
    [now],
  );
  return { ...DEFAULTS, updatedAt: now };
}

function clamp(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export async function updateWhatsAppSettings(
  input: Partial<Pick<WhatsAppSettings, 'autoApprove' | 'dailyAdLimit' | 'weeklyAdLimit' | 'batchSize'>>,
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
  };
  const now = isoNow();
  await run(
    `UPDATE whatsapp_settings
        SET auto_approve = ?, daily_ad_limit = ?, weekly_ad_limit = ?, batch_size = ?, updated_at = ?
      WHERE id = 'default'`,
    [
      next.autoApprove ? 1 : 0,
      next.dailyAdLimit,
      next.weeklyAdLimit,
      next.batchSize,
      now,
    ],
  );
  return { ...next, updatedAt: now };
}
