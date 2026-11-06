import { type NextRequest } from 'next/server';
import { assertSameOrigin, errorResponse, json } from '@/lib/api';
import { destroySession } from '@/lib/auth/session';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    await destroySession();
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
