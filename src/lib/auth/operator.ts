import 'server-only';

import { ApiError } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { one } from '@/lib/db/client';
import type { Profile } from '@/lib/types';

function configuredOperators() {
  return (process.env.QUICK_ADS_OPERATOR_EMAILS || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * The operator console is never linked from the customer dashboard. Access is
 * restricted to QUICK_ADS_OPERATOR_EMAILS. When that list is unset (a fresh
 * single-operator deployment), only the first registered account is allowed.
 */
export async function operatorAllowed(user?: Profile | null) {
  const current = user ?? (await getSessionUser());
  if (!current) return false;

  const allowlist = configuredOperators();
  if (allowlist.length > 0) return allowlist.includes(current.email.toLowerCase());

  const first = await one<{ email: string }>(
    'SELECT email FROM users ORDER BY created_at ASC, email ASC LIMIT 1',
  );
  return Boolean(first) && String(first!.email).toLowerCase() === current.email.toLowerCase();
}

export async function requireOperator() {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, 'Sign in to use the operator console.');
  if (!(await operatorAllowed(user))) {
    throw new ApiError(403, 'This console is restricted to the Quick Ads operator.');
  }
  return user;
}
