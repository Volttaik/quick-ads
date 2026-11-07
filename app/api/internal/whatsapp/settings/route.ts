import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { getWhatsAppSettings, updateWhatsAppSettings } from '@/lib/db/whatsapp-settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  autoApprove: z.boolean().optional(),
  dailyAdLimit: z.number().int().min(0).max(10).optional(),
  weeklyAdLimit: z.number().int().min(1).max(20).optional(),
  batchSize: z.number().int().min(1).max(100).optional(),
});

export async function GET(request: NextRequest) {
  try {
    verifyInternalRequest(request, '');
    return json({ settings: await getWhatsAppSettings() });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, 'Those distribution settings are not valid.');
    return json({ settings: await updateWhatsAppSettings(parsed.data) });
  } catch (error) {
    return errorResponse(error);
  }
}
