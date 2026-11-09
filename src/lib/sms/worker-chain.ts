import 'server-only';

import { after } from 'next/server';

/**
 * Triggers for the SMS worker, which has no cron entry of its own.
 *
 * Each worker run is short-lived and bounded; when it leaves work behind it
 * arranges its own successor 60 seconds later. If a successor is ever lost —
 * a deployment, a torn-down function, an unset environment variable — the
 * queue is still durable in Turso, but nothing wakes it up. So the app also
 * kicks the worker when a signed-in visitor opens it, and every refusal is
 * logged instead of failing silently.
 */

const MAX_DELAY_MS = 60_000;
const FETCH_TIMEOUT_MS = 20_000;
/** At most one opportunistic kick per process per window. */
const KICK_INTERVAL_MS = 30_000;

let lastKickAt = 0;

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

async function triggerWorker(origin: string, secret: string) {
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
        `[sms-worker] The worker returned HTTP ${response.status}; the queue stays durable in Turso.`,
      );
    }
  } catch (error) {
    console.error(
      '[sms-worker] The worker could not be triggered; the queue stays durable in Turso.',
      error,
    );
  }
}

function workerEndpoint(input: { origin?: string | null }) {
  const secret = process.env.CRON_SECRET?.trim();
  const origin = resolveWorkerOrigin(input.origin);
  if (!secret) {
    console.error(
      '[sms-worker] CRON_SECRET is not configured, so the campaign queue cannot be triggered.',
    );
    return { error: 'cron_secret_missing' as const };
  }
  if (!origin) {
    console.error(
      '[sms-worker] No public worker origin (APP_URL or a Vercel host), so the campaign queue cannot be triggered.',
    );
    return { error: 'worker_origin_missing' as const };
  }
  return { secret, origin };
}

/**
 * Kicks the worker right away (after the current response). Any signed-in page
 * render can call this: it is cheap, throttled per process, and the worker is
 * idempotent, so an extra kick can only pick up work that is due.
 */
export function kickSmsWorker(input: { origin?: string | null } = {}): WorkerChainResult {
  const target = workerEndpoint(input);
  if ('error' in target) {
    return { scheduled: false, delayMs: 0, reason: target.error };
  }
  if (Date.now() - lastKickAt < KICK_INTERVAL_MS) {
    return { scheduled: false, delayMs: 0, reason: 'throttled' };
  }

  try {
    lastKickAt = Date.now();
    after(async () => {
      await triggerWorker(target.origin, target.secret);
    });
    return { scheduled: true, delayMs: 0, origin: target.origin };
  } catch (error) {
    console.error(
      '[sms-worker] The worker was not kicked because after() is unavailable in this context.',
      error,
    );
    return { scheduled: false, delayMs: 0, reason: 'after_unavailable' };
  }
}

export function scheduleNextWorkerRun(input: {
  nextBatchAt?: string | null;
  delayMs?: number;
  /** The current request's origin, when the caller has one. */
  origin?: string | null;
} = {}): WorkerChainResult {
  const target = workerEndpoint(input);
  if ('error' in target) {
    return { scheduled: false, delayMs: 0, reason: target.error };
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
      await triggerWorker(target.origin, target.secret);
    });
    return { scheduled: true, delayMs: delay, origin: target.origin };
  } catch (error) {
    // Called outside a request scope (for example from a script).
    console.error(
      '[sms-worker] The next batch was not scheduled because after() is unavailable in this context.',
      error,
    );
    return { scheduled: false, delayMs: 0, reason: 'after_unavailable' };
  }
}
