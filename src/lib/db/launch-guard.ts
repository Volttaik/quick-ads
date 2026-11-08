import 'server-only';

import { ApiError } from '@/lib/api';
import { one } from '@/lib/db/client';
import { normalizePhone } from '@/lib/sms/phone';

/**
 * A campaign cannot launch without a number we can genuinely deliver to: the
 * advertiser's complimentary first copy is sent there before the audience
 * batch starts, and it must never go to a malformed or unverified number.
 */
export async function requireDeliverablePhone(userId: string) {
  const row = await one<{ phone: string; whatsapp: string }>(
    'SELECT phone, whatsapp FROM users WHERE id = ?',
    [userId],
  );
  if (normalizePhone(row?.phone || row?.whatsapp || '')) return;
  throw new ApiError(
    422,
    'Add a valid Nigerian phone number to your profile before launching — the first copy of your advertisement is sent there.',
  );
}
