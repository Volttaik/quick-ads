import { type NextRequest } from 'next/server';
import { errorResponse, json, timingSafeEqualText } from '@/lib/api';
import { runSmsDispatch, syncProviderDeliveryReports } from '@/lib/db/submissions';
import { cleanupAbandonedUploads } from '@/lib/db/media';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Protected SMS worker. Vercel Cron calls this once per day (see vercel.json)
 * on the Hobby plan, which limits cron to daily jobs. It processes a bounded
 * batch so a large campaign never runs inside a single request, and can also be
 * called by an external scheduler with the same bearer secret when more frequent
 * dispatch is needed.
 */
async function handle(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return json({ error: 'CRON_SECRET is not configured.' }, 503);
  }
  const authorization = request.headers.get('authorization') || '';
  const provided = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!timingSafeEqualText(provided, secret)) {
    return json({ error: 'Unauthorized worker request.' }, 401);
  }

  const origin = process.env.APP_URL?.replace(/\/$/, '') || request.nextUrl.origin;
  const callbackUrl = process.env.BULKSMS_WEBHOOK_SECRET
    ? `${origin}/api/webhooks/bulksms?secret=${encodeURIComponent(process.env.BULKSMS_WEBHOOK_SECRET)}`
    : undefined;

  const dispatch = await runSmsDispatch({ callbackUrl });
  const reports = await syncProviderDeliveryReports(10).catch(() => ({ checked: 0, updated: 0 }));
  const uploads = await cleanupAbandonedUploads(25).catch(() => ({ checked: 0, removed: 0 }));
  return json({ dispatch, reports, uploads });
}

export async function GET(request: NextRequest) {
  try {
    return await handle(request);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    return await handle(request);
  } catch (error) {
    return errorResponse(error);
  }
}
