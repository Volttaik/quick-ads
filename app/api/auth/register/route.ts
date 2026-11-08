import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, clientKey, errorResponse, json, parseBody, rateLimit } from '@/lib/api';
import { createSession, findUserByEmail, hashPassword, normalizeEmail, toProfile } from '@/lib/auth/session';
import { isoNow, newId, run } from '@/lib/db/client';
import { uniqueUsername } from '@/lib/db/slug-registry';
import { sendWelcomeEmail } from '@/lib/email/resend';

export const runtime = 'nodejs';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(100),
  business: z.string().trim().min(2, 'Enter your business name').max(120),
  email: z.string().trim().email('Enter a valid email'),
  whatsapp: z.string().trim().min(8, 'Enter your WhatsApp number').max(30),
  password: z.string().min(8, 'Use at least 8 characters').max(128),
  terms: z.literal(true, { errorMap: () => ({ message: 'Please accept the terms' }) }),
});

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    rateLimit(clientKey(request, 'register'), 5, 15 * 60 * 1000);
    const input = await parseBody(request, schema);
    const email = normalizeEmail(input.email);
    if (await findUserByEmail(email)) throw new ApiError(409, 'An account with that email already exists.');

    const id = newId();
    const now = isoNow();
    const passwordHash = await hashPassword(input.password);
    const digits = input.whatsapp.replace(/\D/g, '');
    // The handle appears in every public advertisement link, so it is reserved
    // at sign-up and kept stable for the life of the account.
    const username = await uniqueUsername(input.business || input.name);
    await run(
      `INSERT INTO users (id, email, password_hash, name, username, business, whatsapp, phone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, email, passwordHash, input.name.trim(), username, input.business.trim(), digits, digits, now, now],
    );
    await run(
      `INSERT INTO user_preferences
       (user_id, view_milestones, new_reviews, low_balance, weekly_summary, auto_pause, updated_at)
       VALUES (?, 1, 1, 1, 0, 1, ?)`,
      [id, now],
    );
    await createSession(id);
    await sendWelcomeEmail({ id, email, name: input.name }).catch((error) => {
      console.error('[quick-ads] welcome email failed', error);
    });

    const user = await findUserByEmail(email);
    return json({ user: user ? toProfile(user) : null }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
