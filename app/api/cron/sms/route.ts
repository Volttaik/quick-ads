import { type NextRequest } from 'next/server';
import { errorResponse, json, timingSafeEqualText } from '@/lib/api';
import { syncProviderDeliveryReports } from '@/lib/db/submissions';
import { runBatchWorker } from '@/lib/sms/batch-worker';
import { scheduleNextWorkerRun } from '@/lib/sms/worker-chain';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * Recovery worker. Vercel Cron calls this once per day (see vercel.json) on the
 * Hobby plan, which limits cron to daily jobs, and it can also be called by an
 * external scheduler with the same bearer secret.
 *
 * It runs the same bounded batch worker as the continuous chain, so a queue
 * whose successor was lost resumes in batches instead of stalling until the
 * next day, and it re-arms the chain when work is left behind.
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

  const worker = await runBatchWorker({ callbackUrl, timeBudgetMs: 30_000 });
  const chain = worker.more
    ? scheduleNextWorkerRun({
        nextBatchAt: worker.nextBatchAt,
        origin: request.nextUrl.origin,
      })
    : { scheduled: false, delayMs: 0, reason: 'no_work' };
  const reports = await syncProviderDeliveryReports(10).catch(() => ({ checked: 0, updated: 0 }));
  return json({ worker, chain, reports });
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
