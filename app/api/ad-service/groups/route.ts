import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { createGroup, listGroups } from '@/lib/db/contacts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter the group name').max(160),
  inviteUrl: z.string().trim().url('Enter a valid invitation link'),
  isApproved: z.boolean().optional(),
  allowsPromotions: z.boolean().optional(),
});

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to manage groups.');
    return json({ groups: await listGroups(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to manage groups.');
    const input = await parseBody(request, schema);
    return json({ group: await createGroup(user.id, input) }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
