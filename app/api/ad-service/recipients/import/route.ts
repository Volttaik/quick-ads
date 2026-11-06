import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody, rateLimit, clientKey } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { importRecipients } from '@/lib/db/contacts';

export const runtime = 'nodejs';

const schema = z.object({
  text: z.string().trim().min(1, 'Paste at least one contact').max(200_000),
  source: z.string().trim().min(1).max(60).optional(),
});

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to import contacts.');
    rateLimit(clientKey(request, `contact-import:${user.id}`), 10, 60 * 60 * 1000);
    const input = await parseBody(request, schema);
    return json(await importRecipients(user.id, input), 201);
  } catch (error) {
    return errorResponse(error);
  }
}
