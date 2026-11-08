import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { one, run } from '@/lib/db/client';
import { deleteMediaObject } from '@/lib/storage/r2';

export const runtime = 'nodejs';

const schema = z.object({ key: z.string().trim().min(1).max(500) });

/** Removes an uploaded file that has not been attached to an advertisement. */
export async function DELETE(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to remove media.');
    const { key } = await parseBody(request, schema);
    if (!key.startsWith(`ads/${user.id}/`) || key.includes('..')) {
      throw new ApiError(422, 'That upload does not belong to this account.');
    }
    const attached = await one<{ id: string }>(
      'SELECT id FROM advertisement_media WHERE object_key = ? LIMIT 1',
      [key],
    );
    if (attached) {
      throw new ApiError(409, 'This file is already part of an advertisement. Edit the advertisement to remove it.');
    }
    await deleteMediaObject(key);
    await run('DELETE FROM media_upload_intents WHERE owner_id = ? AND object_key = ?', [user.id, key]);
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
