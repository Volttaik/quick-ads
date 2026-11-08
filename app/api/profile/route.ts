import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser, toProfile } from '@/lib/auth/session';
import { isoNow, one, run } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(100),
  business: z.string().trim().min(2, 'Enter your business name').max(120),
  phone: z.string().trim().max(30).optional().default(''),
  whatsapp: z.string().trim().min(8, 'Enter your WhatsApp number').max(30),
  location: z.string().trim().max(120).optional().default(''),
  bio: z.string().trim().max(500).optional().default(''),
  avatarKey: z.string().optional(),
});

type UserRow = {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  username: string | null;
  business: string;
  whatsapp: string;
  phone: string;
  location: string;
  bio: string;
  avatar_key: string | null;
  created_at: string;
  updated_at: string;
};

export async function PATCH(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to update your profile.');
    const input = await parseBody(request, schema);
    if (input.avatarKey !== undefined) {
      if (input.avatarKey && (!input.avatarKey.startsWith(`avatars/${user.id}/`) || input.avatarKey.includes('..'))) {
        throw new ApiError(422, 'That avatar upload does not belong to this account.');
      }
    }
    await run(
      `UPDATE users SET name = ?, business = ?, phone = ?, whatsapp = ?, location = ?, bio = ?,
        avatar_key = COALESCE(?, avatar_key), updated_at = ? WHERE id = ?`,
      [
        input.name.trim(),
        input.business.trim(),
        input.phone?.replace(/\D/g, '') || '',
        input.whatsapp.replace(/\D/g, ''),
        input.location?.trim() || '',
        input.bio?.trim() || '',
        input.avatarKey === undefined ? null : input.avatarKey || null,
        isoNow(),
        user.id,
      ],
    );
    const row = await one<UserRow>('SELECT * FROM users WHERE id = ?', [user.id]);
    if (!row) throw new ApiError(404, 'Account not found.');
    return json({ user: toProfile(row) });
  } catch (error) {
    return errorResponse(error);
  }
}
