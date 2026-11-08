import { type NextRequest } from 'next/server';
import { assertSameOrigin, errorResponse, json } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { deletePersonalContact } from '@/lib/db/personal-contacts';
import { ApiError } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Removes one of the signed-in advertiser's own contacts. */
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to manage your contacts.');
    const { id } = await context.params;
    return json(await deletePersonalContact(user.id, id));
  } catch (error) {
    return errorResponse(error);
  }
}
