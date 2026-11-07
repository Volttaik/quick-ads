import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { getIntroState, markIntroSent } from '@/lib/db/contacts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  phone: z.string().trim().min(8).max(20),
  mark: z.boolean().optional(),
  messageId: z.string().max(200).optional(),
});

/**
 * First-contact introduction state for the WhatsApp service. `mark: true` is
 * sent only after WhatsApp accepted the introduction message.
 */
export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, 'A valid phone number is required.');
    const { phone, mark, messageId } = parsed.data;
    const state = mark ? await markIntroSent(phone, messageId) : await getIntroState(phone);
    return json(state);
  } catch (error) {
    return errorResponse(error);
  }
}
