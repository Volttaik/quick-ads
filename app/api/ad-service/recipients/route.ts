import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import {
  createRecipient,
  listRecipientDirectory,
  listRecipients,
  recipientConsentCounts,
} from '@/lib/db/contacts';
import type { ConsentStatus } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter the recipient name').max(120),
  phone: z.string().trim().min(8, 'Enter a phone number with country code').max(30),
  category: z.string().trim().max(60).optional(),
  consentStatus: z.enum(['pending', 'subscribed']).optional(),
});

const STATUSES = new Set(['all', 'pending', 'subscribed', 'unsubscribed']);

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to manage recipients.');

    const params = request.nextUrl.searchParams;
    const search = params.get('search') || undefined;
    const rawStatus = params.get('status') || '';
    const status = (STATUSES.has(rawStatus) ? rawStatus : 'all') as ConsentStatus | 'all';
    const paged = params.has('page') || params.has('search') || params.has('status');

    // The campaign picker requests the full consented list without paging.
    if (!paged) {
      return json({ recipients: await listRecipients(user.id), counts: await recipientConsentCounts(user.id) });
    }

    const page = Math.max(1, Number(params.get('page')) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(params.get('pageSize')) || 25));
    return json(await listRecipientDirectory(user.id, { search, status, page, pageSize }));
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
