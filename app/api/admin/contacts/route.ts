import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { requireAdmin } from '@/lib/auth/admin';
import {
  contactCounts,
  listContacts,
  markDnd,
  setApproval,
  suppressPhone,
  upsertContact,
} from '@/lib/db/contacts';
import { validatePhone } from '@/lib/sms/phone';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const params = request.nextUrl.searchParams;
    const [contacts, counts] = await Promise.all([
      listContacts({
        search: params.get('q') || '',
        status: params.get('status') || '',
        approval: params.get('approval') || '',
        page: Number(params.get('page')) || 1,
        pageSize: Number(params.get('pageSize')) || 25,
        reveal: true,
      }),
      contactCounts(),
    ]);
    return json({ contacts, counts });
  } catch (error) {
    return errorResponse(error);
  }
}

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('upsert'),
    phone: z.string().min(6).max(40),
    displayName: z.string().max(120).optional(),
    consent: z.boolean().optional(),
    approve: z.boolean().optional(),
    source: z.string().max(60).optional(),
  }),
  z.object({ action: z.literal('suppress'), phone: z.string().min(6).max(40) }),
  z.object({ action: z.literal('approve'), phone: z.string().min(6).max(40), approve: z.boolean() }),
  z.object({
    action: z.literal('dnd'),
    phone: z.string().min(6).max(40),
    status: z.enum(['unknown', 'clear', 'registered']),
  }),
  z.object({
    action: z.literal('import'),
    contacts: z
      .array(
        z.object({
          phone: z.string().min(6).max(40),
          name: z.string().max(120).optional(),
          consent: z.boolean().optional(),
        }),
      )
      .max(5000),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    await requireAdmin();
    const input = await parseBody(request, actionSchema);

    if (input.action === 'import') {
      let imported = 0;
      let invalid = 0;
      const seen = new Set<string>();
      for (const item of input.contacts) {
        const validation = validatePhone(item.phone);
        if (!validation.valid) {
          invalid += 1;
          continue;
        }
        if (seen.has(validation.phone)) continue;
        seen.add(validation.phone);
        await upsertContact({
          phone: validation.phone,
          displayName: item.name,
          consent: item.consent !== false,
          approve: false,
          source: 'admin_import',
        });
        imported += 1;
      }
      return json({ imported, invalid, duplicates: input.contacts.length - imported - invalid });
    }

    if (input.action === 'suppress') {
      return json(await suppressPhone(input.phone, { reason: 'stop', source: 'admin' }));
    }
    if (input.action === 'approve') {
      return json(await setApproval(input.phone, input.approve));
    }
    if (input.action === 'dnd') {
      return json(await markDnd(input.phone, input.status));
    }
    if (input.action === 'upsert') {
      return json(
        await upsertContact({
          phone: input.phone,
          displayName: input.displayName,
          consent: input.consent !== false,
          approve: input.approve === true,
          source: input.source || 'admin',
        }),
      );
    }
    throw new ApiError(400, 'Unknown contact action.');
  } catch (error) {
    return errorResponse(error);
  }
}
