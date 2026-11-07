import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { requireAdmin } from '@/lib/auth/admin';
import { smsQueueStats } from '@/lib/db/submissions';
import { getSmsSettings, updateSmsSettings } from '@/lib/db/sms-settings';
import { getSmsProvider, smsProviderConfigured } from '@/lib/sms/provider';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Owner-only provider diagnostics: balance, approved sender IDs and queue. */
export async function GET() {
  try {
    await requireAdmin();
    const settings = await getSmsSettings();
    const provider = getSmsProvider();
    const [balance, senderIds, queue] = await Promise.all([
      smsProviderConfigured() ? provider.balance().catch(() => null) : Promise.resolve(null),
      smsProviderConfigured() ? provider.senderIds().catch(() => null) : Promise.resolve(null),
      smsQueueStats(),
    ]);
    return json({
      configured: smsProviderConfigured(),
      provider: provider.name,
      senderId: settings.senderId,
      settings,
      balance,
      senderIds,
      queue,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

const settingsSchema = z.object({
  senderId: z.string().max(11).optional(),
  batchSize: z.number().int().min(1).max(200).optional(),
  dailySendLimit: z.number().int().min(1).max(100000).optional(),
  hourlySendLimit: z.number().int().min(1).max(20000).optional(),
  maxAttempts: z.number().int().min(1).max(10).optional(),
  minSpacingHours: z.number().int().min(1).max(720).optional(),
  dailyAdLimit: z.number().int().min(0).max(10).optional(),
  weeklyAdLimit: z.number().int().min(1).max(20).optional(),
  requireConsent: z.boolean().optional(),
  requireApproval: z.boolean().optional(),
  costPerPageKobo: z.number().int().min(1).optional(),
});

/** Owner-only operational settings, including the consent/approval gates. */
export async function PATCH(request: NextRequest) {
  try {
    assertSameOrigin(request);
    await requireAdmin();
    const input = await parseBody(request, settingsSchema);
    return json({ settings: await updateSmsSettings(input) });
  } catch (error) {
    return errorResponse(error);
  }
}
