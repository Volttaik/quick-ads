import 'server-only';

import { after } from 'next/server';

/**
 * Schedules the next worker execution without a cron job.
 *
 * Each worker run is short-lived and bounded; when it leaves work behind it
 * arranges its own successor. The delay is the remaining part of the campaign's
 * 60-second batch window, so batches follow one another instead of piling up.
 *
 * If the platform terminates the scheduler before it fires, nothing is lost:
 * the queue, the batch counter and `available_at` are already persisted in
 * Turso, and the next trigger (a verified payment or the daily recovery worker)
 * resumes exactly where the campaign stopped.
 */

const MAX_DELAY_MS = 60_000;

export function scheduleNextWorkerRun(input: {
  nextBatchAt?: string | null;
  delayMs?: number;
} = {}) {
  const secret = process.env.CRON_SECRET?.trim();
  const origin = (process.env.APP_URL || '').replace(/\/+$/, '');
  // Without a secret or a public origin the chain cannot be authenticated;
  // the queue is still durable and the recovery worker picks it up.
  if (!secret || !origin) return false;

  const fromSchedule =
    input.nextBatchAt && Number.isFinite(Date.parse(input.nextBatchAt))
      ? Date.parse(input.nextBatchAt) - Date.now()
      : Number.NaN;
  const requested = Number.isFinite(input.delayMs as number)
    ? Number(input.delayMs)
    : fromSchedule;
  const delay = Math.min(
    MAX_DELAY_MS,
    Math.max(0, Number.isFinite(requested) ? requested : 60_000),
  );

  try {
    after(async () => {
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      try {
        // The successor is an independent invocation. The call is bounded so a
        // slow batch never holds this function open indefinitely.
        await fetch(`${origin}/api/worker/sms`, {
          method: 'POST',
          headers: { authorization: `Bearer ${secret}` },
          cache: 'no-store',
          signal: AbortSignal.timeout(20_000),
        });
      } catch {
        // The durable queue is the source of truth; the recovery worker is the
        // fallback if the platform drops this request.
      }
    });
    return true;
  } catch {
    // Called outside a request scope (for example from a script).
    return false;
  }
}
