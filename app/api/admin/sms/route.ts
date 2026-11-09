import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { requireAdmin } from '@/lib/auth/admin';
import { smsQueueStats } from '@/lib/db/submissions';
import { getSmsSettings, updateSmsSettings } from '@/lib/db/sms-settings';
import { audienceGroupStats, refreshAudienceGroups } from '@/lib/db/audience-groups';
import { getSmsProvider, smsProviderConfigured } from '@/lib/sms/provider';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Owner-only provider diagnostics: balance, approved sender IDs and queue. */
export async function GET() {
  try {
    await requireAdmin();
    const settings = await getSmsSettings();
    const provider = getSmsProvider();
    const [balance, senderIds, queue, groups] = await Promise.all([
      smsProviderConfigured() ? provider.balance().catch(() => null) : Promise.resolve(null),
      smsProviderConfigured() ? provider.senderIds().catch(() => null) : Promise.resolve(null),
      smsQueueStats(),
      audienceGroupStats(),
    ]);
    return json({
      configured: smsProviderConfigured(),
      provider: provider.name,
      senderId: settings.senderId,
      settings,
      balance,
      senderIds,
      queue,
      groups,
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
  minSpacingHours: z.number().int().min(48).max(720).optional(),
  dailyAdLimit: z.number().int().min(0).max(10).optional(),
  weeklyAdLimit: z.number().int().min(1).max(20).optional(),
  requireConsent: z.boolean().optional(),
  requireApproval: z.boolean().optional(),
  audienceGroupSize: z.number().int().min(1).max(200).optional(),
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

const rebuildSchema = z.object({
  action: z.literal('rebuild-groups'),
  size: z.number().int().min(1).max(200).optional(),
});

/**
 * Rebuilds the audience phone groups from the current contact roster. Normally
 * automatic on the next dispatch; this exists so the owner can regroup after a
 * large import without waiting for a campaign.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    await requireAdmin();
    const input = await parseBody(request, rebuildSchema);
    const settings = await getSmsSettings();
    const groups = await refreshAudienceGroups({
      ...settings,
      size: input.size ?? settings.audienceGroupSize,
    });
    return json({ groups });
  } catch (error) {
    return errorResponse(error);
  }
}
