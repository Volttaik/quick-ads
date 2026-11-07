import 'server-only';

import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { ZodError, type ZodSchema } from 'zod';

export class ApiError extends Error {
  status: number;
  fields?: Record<string, string>;

  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export function json<T>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}

/** Constant-time comparison for worker and webhook secrets. */
export function timingSafeEqualText(provided: string, expected: string) {
  const left = Buffer.from(String(provided || ''), 'utf8');
  const right = Buffer.from(String(expected || ''), 'utf8');
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

export function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return NextResponse.json({ error: error.message, fields: error.fields }, { status: error.status });
  }
  if (error instanceof ZodError) {
    const fields = Object.fromEntries(
      error.issues.map((issue) => [issue.path.join('.') || 'form', issue.message]),
    );
    return NextResponse.json({ error: 'Please check the highlighted fields.', fields }, { status: 422 });
  }
  console.error('[quick-ads] unhandled API error', error);
  return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
}

export async function parseBody<T>(request: NextRequest, schema: ZodSchema<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, 'A valid JSON body is required.');
  }
  return schema.parse(body);
}

export function assertSameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin');
  if (!origin) return;

  const allowedHosts = new Set<string>();
  try {
    allowedHosts.add(new URL(origin).host);
  } catch {
    throw new ApiError(403, 'Invalid request origin.');
  }

  const host = request.headers.get('host');
  if (host) allowedHosts.add(host);
  if (process.env.APP_URL) {
    try {
      allowedHosts.add(new URL(process.env.APP_URL).host);
    } catch {
      // APP_URL is validated where it is used for links; an invalid optional
      // value must not make local origin checks throw.
    }
  }

  if (!allowedHosts.has(new URL(origin).host)) {
    throw new ApiError(403, 'Cross-origin request blocked.');
  }
}

type RateBucket = { count: number; resetAt: number };
const buckets = new Map<string, RateBucket>();

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  existing.count += 1;
  if (existing.count > limit) {
    throw new ApiError(429, 'Too many requests. Please wait and try again.');
  }
}

export function clientKey(request: NextRequest, suffix = '') {
  const forwarded = request.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'local';
  return `${ip}:${suffix}`;
}

export async function requireJson(request: NextRequest) {
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiError(415, 'Content-Type must be application/json.');
  }
}
