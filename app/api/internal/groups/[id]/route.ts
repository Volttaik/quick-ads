import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { one } from '@/lib/db/client';
import { recordGroupJoin } from '@/lib/db/contacts';
import { verifyInternalRequest } from '@/lib/security/hmac';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  whatsappGroupId: z.string().max(200).optional(),
  name: z.string().max(160).optional(),
  memberCount: z.number().int().min(0).max(1_000_000).optional(),
  status: z.enum(['joined', 'restricted', 'invalid', 'left']),
  error: z.string().max(1000).optional(),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new ApiError(400, 'Invalid JSON payload.');
    }
    const input = schema.parse(body);
    const { id } = await context.params;
    const group = await one<{ owner_id: string }>('SELECT owner_id FROM whatsapp_groups WHERE id = ?', [id]);
    if (!group) throw new ApiError(404, 'WhatsApp group not found.');
    return json({ group: await recordGroupJoin(group.owner_id, id, input) });
  } catch (error) {
    return errorResponse(error);
  }
}
