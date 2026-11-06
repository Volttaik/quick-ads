import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { createRecipient, listRecipients } from '@/lib/db/contacts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter the recipient name').max(120),
  phone: z.string().trim().min(8, 'Enter a phone number with country code').max(30),
  category: z.string().trim().max(60).optional(),
  consentStatus: z.enum(['pending', 'subscribed']).optional(),
});

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to manage recipients.');
    return json({ recipients: await listRecipients(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to manage recipients.');
    const input = await parseBody(request, schema);
    return json({ recipient: await createRecipient(user.id, input) }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
