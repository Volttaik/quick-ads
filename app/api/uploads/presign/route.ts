import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, clientKey, errorResponse, json, parseBody, rateLimit } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { createUploadUrl } from '@/lib/storage/r2';
import { isoNow, newId, run } from '@/lib/db/client';

export const runtime = 'nodejs';

const schema = z.object({
  filename: z.string().trim().min(1).max(240),
  contentType: z.string().trim().min(1).max(120),
  size: z.number().int().positive(),
  namespace: z.enum(['ads', 'avatars']).default('ads'),
});

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to upload media.');
    rateLimit(clientKey(request, `upload:${user.id}`), 30, 10 * 60 * 1000);
    const input = await parseBody(request, schema);
    if (input.namespace === 'avatars' && !input.contentType.startsWith('image/')) {
      throw new ApiError(422, 'Profile photos must be images.');
    }
    const kind = input.contentType.startsWith('video/') ? 'video' : 'image';
    if (input.namespace === 'avatars' && kind === 'video') {
      throw new ApiError(422, 'Profile photos must be images.');
    }
    const upload = await createUploadUrl({
      userId: user.id,
      contentType: input.contentType,
      size: input.size,
      kind,
      namespace: input.namespace,
    });
    const uploadId = newId();
    await run(
      `INSERT INTO media_upload_intents
        (id, owner_id, object_key, namespace, kind, mime_type, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [uploadId, user.id, upload.key, input.namespace ?? 'ads', kind, input.contentType, input.size, isoNow()],
    );
    return json({ ...upload, kind, uploadId }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
