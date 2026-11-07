import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { syncGroups } from '@/lib/db/audience';
import { getWhatsAppSettings } from '@/lib/db/whatsapp-settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const participant = z.object({
  id: z.string().max(120).optional(),
  lid: z.string().max(120).optional(),
  phoneNumber: z.string().max(120).optional(),
  name: z.string().max(160).optional(),
  admin: z.string().max(40).optional(),
});

const group = z.object({
  whatsappGroupId: z.string().min(5).max(120),
  name: z.string().max(200).optional(),
  memberCount: z.number().int().min(0).max(1_000_000).nullable().optional(),
  // Only the service's explicit operator configuration sets these.
  authorized: z.boolean().optional(),
  allowsPromotions: z.boolean().optional(),
  announce: z.boolean().optional(),
  botIsAdmin: z.boolean().optional(),
  // Sent only when the bot detected a changed group, unless this is a full
  // reconciliation. Membership is never consent.
  participants: z.array(participant).max(5000).optional(),
  fingerprint: z.string().max(200).optional(),
});

const schema = z.object({
  groups: z.array(group).max(500),
  fullSync: z.boolean().optional(),
  removedGroupIds: z.array(z.string().max(120)).max(500).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, 'A valid group list is required.');
    const settings = await getWhatsAppSettings();
    const { groups, fullSync, removedGroupIds } = parsed.data;
    return json(
      await syncGroups(groups, {
        autoApprove: settings.autoApprove,
        fullSync,
        removedGroupIds,
      }),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
