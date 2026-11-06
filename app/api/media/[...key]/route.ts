import { type NextRequest } from 'next/server';
import { ApiError, errorResponse } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { one } from '@/lib/db/client';
import { getObject } from '@/lib/storage/r2';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ key: string[] }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view this media.');
    const { key: parts } = await context.params;
    const key = parts.map((part) => decodeURIComponent(part)).join('/');
    if (!key || key.includes('..') || key.length > 500) throw new ApiError(400, 'Invalid media key.');

    if (key.startsWith(`avatars/${user.id}/`)) {
      // The owner may read their avatar.
    } else if (key.startsWith('ads/')) {
      const media = await one<{ owner_id: string; status: string }>(
        `SELECT a.owner_id, a.status FROM advertisement_media m
         JOIN advertisements a ON a.id = m.advertisement_id
         WHERE m.object_key = ? LIMIT 1`,
        [key],
      );
      if (!media) throw new ApiError(404, 'Media not found.');
      if (media.owner_id !== user.id && media.status !== 'active') {
        throw new ApiError(403, 'This media is private.');
      }
    } else {
      throw new ApiError(403, 'This media is private.');
    }

    const object = await getObject(key);
    if (!object.Body) throw new ApiError(404, 'Media not found.');
    const body = object.Body as { transformToWebStream?: () => ReadableStream; transformToByteArray?: () => Promise<Uint8Array> };
    const stream = body.transformToWebStream
      ? body.transformToWebStream()
      : body.transformToByteArray
        ? new ReadableStream({
            async start(controller) {
              controller.enqueue(await body.transformToByteArray!());
              controller.close();
            },
          })
        : null;
    if (!stream) throw new ApiError(502, 'Media storage returned an unreadable object.');

    return new Response(stream, {
      headers: {
        'content-type': object.ContentType || 'application/octet-stream',
        'content-length': object.ContentLength ? String(object.ContentLength) : '',
        'cache-control': 'private, max-age=3600',
        'content-disposition': 'inline',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
