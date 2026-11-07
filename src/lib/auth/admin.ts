import 'server-only';

import { ApiError } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';

function adminEmails() {
  return new Set(
    (process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isAdminEmail(email: string) {
  const allowed = adminEmails();
  return allowed.size > 0 && allowed.has(String(email || '').trim().toLowerCase());
}

/** The contact directory is platform-owned and never exposed to advertisers. */
export async function requireAdmin() {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, 'Sign in to continue.');
  if (!isAdminEmail(user.email)) throw new ApiError(403, 'This area is restricted to the platform owner.');
  return user;
}
