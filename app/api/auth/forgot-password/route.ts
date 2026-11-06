import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { assertSameOrigin, clientKey, errorResponse, json, parseBody, rateLimit } from '@/lib/api';
import { createPasswordReset, findUserByEmail, normalizeEmail } from '@/lib/auth/session';
import { sendPasswordResetEmail } from '@/lib/email/resend';

export const runtime = 'nodejs';

const schema = z.object({ email: z.string().trim().email('Enter a valid email') });

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const input = await parseBody(request, schema);
    rateLimit(clientKey(request, `forgot:${normalizeEmail(input.email)}`), 4, 60 * 60 * 1000);
    const user = await findUserByEmail(normalizeEmail(input.email));
    if (user) {
      const { token } = await createPasswordReset(user.id);
      const base = (process.env.APP_URL || request.nextUrl.origin).replace(/\/$/, '');
      const resetUrl = `${base}/reset-password?token=${encodeURIComponent(token)}`;
      const result = await sendPasswordResetEmail({ id: user.id, email: user.email }, resetUrl);
      if (result.reason === 'not_configured' && process.env.NODE_ENV !== 'production') {
        console.info(`[quick-ads dev password reset] ${resetUrl}`);
      }
    }
    return json({ ok: true, message: 'If that account exists, a reset link has been sent.' });
  } catch (error) {
    return errorResponse(error);
  }
}
