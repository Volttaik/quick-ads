import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { recordSubmissionResult } from '@/lib/db/submissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

const destination = z.object({
  address: z.string().max(200),
  type: z.enum(['recipient', 'group', 'status']),
  status: z.enum(['sent', 'delivered', 'read', 'failed', 'skipped']),
  messageId: z.string().max(200).optional(),
  error: z.string().max(500).optional(),
});

const schema = z.object({
  workerId: z.string().trim().min(1).max(120),
  outcome: z.enum(['published', 'failed', 'deferred']),
  deferSeconds: z.number().int().min(15).max(86_400).optional(),
  error: z.string().max(2000).optional(),
  summary: z
    .object({
      total: z.number().int().min(0).max(10_000).optional(),
      sent: z.number().int().min(0).max(10_000).optional(),
      delivered: z.number().int().min(0).max(10_000).optional(),
      read: z.number().int().min(0).max(10_000).optional(),
      statusViews: z.number().int().min(0).max(10_000).optional(),
      target: z.number().int().min(0).max(1_000_000).optional(),
      uniqueReached: z.number().int().min(0).max(1_000_000).optional(),
      shortfall: z.number().int().min(0).max(1_000_000).optional(),
      failed: z.number().int().min(0).max(10_000).optional(),
      skipped: z.number().int().min(0).max(10_000).optional(),
      destinations: z.array(destination).max(500).optional(),
    })
    .optional(),
});

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, parsed.error.issues[0]?.message || 'Invalid result payload.');
    const { id } = await context.params;
    return json(await recordSubmissionResult({ id, ...parsed.data }));
  } catch (error) {
    return errorResponse(error);
  }
}
