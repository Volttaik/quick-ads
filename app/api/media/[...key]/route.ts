import { type NextRequest } from 'next/server';
import { ApiError, errorResponse } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { one } from '@/lib/db/client';
import { getObject } from '@/lib/storage/r2';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ key: string[] }> };

/**
 * Serves stored media. Creatives on a live public advertisement are public;
 * drafts, unpaid orders and profile photos stay private to their owner.
 *
 * Range requests are supported so a video can start playing and seek without
 * downloading the whole file first.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const user = await getSessionUser();
    const { key: parts } = await context.params;
    const key = parts.map((part) => decodeURIComponent(part)).join('/');
    if (!key || key.includes('..') || key.length > 500) throw new ApiError(400, 'Invalid media key.');

    let publicMedia = false;
    if (key.startsWith('avatars/')) {
      if (!user || !key.startsWith(`avatars/${user.id}/`)) {
        throw new ApiError(403, 'This media is private.');
      }
    } else if (key.startsWith('ads/')) {
      const media = await one<{
        owner_id: string;
        status: string;
        archived_at: string | null;
        order_status: string | null;
        submission_status: string | null;
      }>(
        `SELECT a.owner_id, a.status, a.archived_at,
                o.status AS order_status, s.status AS submission_status
           FROM advertisement_media m
           JOIN advertisements a ON a.id = m.advertisement_id
           LEFT JOIN advertisement_orders o ON o.advertisement_id = a.id
           LEFT JOIN advertisement_submissions s ON s.advertisement_id = a.id
          WHERE m.object_key = ? LIMIT 1`,
        [key],
      );
      if (!media) throw new ApiError(404, 'Media not found.');
      // A creative on a live public advertisement is public by design. Drafts,
      // unpaid orders and deleted campaigns stay private to their owner.
      publicMedia =
        !media.archived_at &&
        (media.order_status === 'successful' ||
          ['pending', 'processing', 'published'].includes(media.submission_status || ''));
      if ((!user || media.owner_id !== user.id) && !publicMedia) {
        throw new ApiError(403, 'This media is private.');
      }
    } else {
      throw new ApiError(403, 'This media is private.');
    }

    const range = request.headers.get('range') || undefined;
    let object;
    try {
      object = await getObject(key, range);
    } catch (rangeError) {
      if (!range) throw rangeError;
      // A malformed range must not break playback: fall back to the full object.
      object = await getObject(key);
    }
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

    const partial = Boolean(range && object.ContentRange);
    const headers: Record<string, string> = {
      'content-type': object.ContentType || 'application/octet-stream',
      'cache-control': publicMedia ? 'public, max-age=300, s-maxage=3600' : 'private, max-age=3600',
      'content-disposition': 'inline',
      'content-security-policy': "default-src 'none'; media-src 'self'; sandbox",
      'x-content-type-options': 'nosniff',
      'accept-ranges': 'bytes',
    };
    if (object.ContentLength) headers['content-length'] = String(object.ContentLength);
    if (object.ContentRange) headers['content-range'] = object.ContentRange;

    return new Response(stream, { status: partial ? 206 : 200, headers });
  } catch (error) {
    return errorResponse(error);
  }
}
