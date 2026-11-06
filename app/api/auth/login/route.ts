import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, clientKey, errorResponse, json, parseBody, rateLimit } from '@/lib/api';
import {
  createSession,
  findUserByEmail,
  normalizeEmail,
  purgeExpiredSessions,
  toProfile,
  verifyPassword,
} from '@/lib/auth/session';

export const runtime = 'nodejs';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
});

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    rateLimit(clientKey(request, 'login'), 10, 15 * 60 * 1000);
    const input = await parseBody(request, schema);
    const user = await findUserByEmail(normalizeEmail(input.email));
    if (!user || !(await verifyPassword(input.password, user.password_hash))) {
      throw new ApiError(401, 'Email or password is incorrect.');
    }
    await purgeExpiredSessions();
    await createSession(user.id);
    return json({ user: toProfile(user) });
  } catch (error) {
    return errorResponse(error);
  }
}
