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
 * resumes exactly where the campaign stopped. That is why a missed successor
 * must be visible in the logs instead of failing silently.
 */

const MAX_DELAY_MS = 60_000;
const FETCH_TIMEOUT_MS = 20_000;

/** Adds a scheme to the bare host names Vercel exposes. */
function normalizeOrigin(value: string | null | undefined) {
  const trimmed = (value || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  // APP_URL is occasionally configured as a bare host such as example.com.
  if (/^[a-z0-9.-]+(:\d+)?$/i.test(trimmed)) return `https://${trimmed}`;
  return '';
}

/**
 * The public origin the worker calls back on. `APP_URL` wins, but a deployment
 * always knows its own host, so a missing `APP_URL` (or a bare host configured
 * without a scheme) must not stop the chain.
 */
export function resolveWorkerOrigin(explicit?: string | null) {
  return (
    normalizeOrigin(explicit) ||
    normalizeOrigin(process.env.APP_URL) ||
    normalizeOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL) ||
    normalizeOrigin(process.env.VERCEL_URL)
  );
}

export type WorkerChainResult = {
  scheduled: boolean;
  delayMs: number;
  origin?: string;
  reason?: string;
};

export function scheduleNextWorkerRun(input: {
  nextBatchAt?: string | null;
  delayMs?: number;
  /** The current request's origin, when the caller has one. */
  origin?: string | null;
} = {}): WorkerChainResult {
  const secret = process.env.CRON_SECRET?.trim();
  const origin = resolveWorkerOrigin(input.origin);
  if (!secret) {
    console.error(
      '[sms-worker] CRON_SECRET is not configured, so the campaign queue cannot schedule its next batch.',
    );
    return { scheduled: false, delayMs: 0, reason: 'cron_secret_missing' };
  }
  if (!origin) {
    console.error(
      '[sms-worker] No public worker origin (APP_URL or a Vercel host), so the campaign queue cannot schedule its next batch.',
    );
    return { scheduled: false, delayMs: 0, reason: 'worker_origin_missing' };
  }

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
        const response = await fetch(`${origin}/api/worker/sms`, {
          method: 'POST',
          headers: { authorization: `Bearer ${secret}` },
          cache: 'no-store',
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!response.ok) {
          console.error(
            `[sms-worker] The next batch was rejected with HTTP ${response.status}; the queue stays durable in Turso.`,
          );
        }
      } catch (error) {
        console.error(
          '[sms-worker] The next batch could not be triggered; the queue stays durable in Turso.',
          error,
        );
      }
    });
    return { scheduled: true, delayMs: delay, origin };
  } catch (error) {
    // Called outside a request scope (for example from a script).
    console.error(
      '[sms-worker] The next batch was not scheduled because after() is unavailable in this context.',
      error,
    );
    return { scheduled: false, delayMs: 0, reason: 'after_unavailable' };
  }
}
