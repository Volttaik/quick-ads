import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, clientKey, errorResponse, json, parseBody, rateLimit } from '@/lib/api';
import {
  findUserForPasswordReset,
  hashPassword,
} from '@/lib/auth/session';
import { isoNow, run, transaction } from '@/lib/db/client';

export const runtime = 'nodejs';

const schema = z.object({
  token: z.string().min(20, 'This reset link is invalid.'),
  password: z.string().min(8, 'Use at least 8 characters').max(128),
});

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    rateLimit(clientKey(request, 'reset-password'), 8, 60 * 60 * 1000);
    const input = await parseBody(request, schema);
    const reset = await findUserForPasswordReset(input.token);
    if (!reset || reset.used_at || reset.expires_at <= isoNow()) {
      throw new ApiError(422, 'This reset link has expired or has already been used.');
    }
    const passwordHash = await hashPassword(input.password);
    const now = isoNow();
    await transaction(async (tx) => {
      await tx.execute({
        sql: 'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
        args: [passwordHash, now, reset.user_id],
      });
      await tx.execute({
        sql: 'UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ?',
        args: [now, reset.token_hash],
      });
      await tx.execute({ sql: 'DELETE FROM sessions WHERE user_id = ?', args: [reset.user_id] });
    });
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
