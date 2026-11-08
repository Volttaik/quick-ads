import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, clientKey, errorResponse, json, parseBody, rateLimit } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { purgeAbandonedUploads, recordUpload } from '@/lib/db/uploads';
import { createUploadUrl } from '@/lib/storage/r2';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  filename: z.string().trim().min(1).max(240),
  contentType: z.string().trim().min(1).max(120),
  size: z.number().int().positive(),
  namespace: z.enum(['ads', 'avatars']).default('ads'),
});

/**
 * Authorises one media upload. The browser PUTs the file straight to R2 with a
 * short-lived presigned URL, so storage credentials never reach the client and
 * the size/type limits are enforced before the upload starts.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to upload media.');
    rateLimit(clientKey(request, `upload:${user.id}`), 60, 10 * 60 * 1000);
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

    if (input.namespace === 'ads') {
      await recordUpload({
        ownerId: user.id,
        key: upload.key,
        kind,
        mimeType: input.contentType,
        size: input.size,
      });
      // Cheap housekeeping: clears media from abandoned drafts.
      await purgeAbandonedUploads(user.id).catch(() => undefined);
    }

    return json({ ...upload, kind }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
