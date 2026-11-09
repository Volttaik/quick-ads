import { type NextRequest } from 'next/server';
import { errorResponse, json, timingSafeEqualText } from '@/lib/api';
import { runBatchWorker } from '@/lib/sms/batch-worker';
import { scheduleNextWorkerRun } from '@/lib/sms/worker-chain';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** A batch of 100 plus the 60-second window fits inside the longer plans. */
export const maxDuration = 300;

/**
 * Continuous SMS batch worker.
 *
 * There is no cron entry for this route: it is triggered by a verified payment
 * and then by its own successor. Every execution claims at most one batch of
 * 100 recipients per campaign, persists the result, and schedules the next one
 * for roughly 60 seconds later.
 */
function callbackUrl(request: NextRequest) {
  const origin = (process.env.APP_URL || request.nextUrl.origin).replace(/\/+$/, '');
  const secret = process.env.BULKSMS_WEBHOOK_SECRET;
  return secret
    ? `${origin}/api/webhooks/bulksms?secret=${encodeURIComponent(secret)}`
    : undefined;
}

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

  const result = await runBatchWorker({ callbackUrl: callbackUrl(request) });
  // `chain` is reported so a drained queue (or a refused successor) is visible
  // in the worker response instead of stalling silently.
  const chain = result.more
    ? scheduleNextWorkerRun({
        nextBatchAt: result.nextBatchAt,
        origin: request.nextUrl.origin,
      })
    : { scheduled: false, delayMs: 0, reason: 'no_work' };
  return json({ worker: result, chain });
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
