import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, clientKey, errorResponse, json, parseBody, rateLimit } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { importPersonalContacts, personalContactStats } from '@/lib/db/personal-contacts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  contacts: z
    .array(
      z.object({
        name: z.string().max(120).optional(),
        phone: z.string().max(40).optional(),
      }),
    )
    .min(1)
    .max(2000),
  // Importing a number is not consent. The advertiser must confirm they have
  // permission to send promotional messages to the selected people.
  consent: z.literal(true),
  source: z.enum(['device', 'csv', 'vcf', 'manual']).optional(),
});

/**
 * Saves selected contacts to the signed-in advertiser's private list. Large
 * imports are uploaded in batches by the browser, and this endpoint is
 * idempotent: re-importing the same numbers never creates duplicates.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to import contacts.');
    rateLimit(clientKey(request, 'contacts-import'), 60, 10 * 60 * 1000);
    const input = await parseBody(request, schema);
    const result = await importPersonalContacts(user.id, {
      contacts: input.contacts,
      source: input.source || 'device',
    });
    return json({ ...result, stats: await personalContactStats(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}
