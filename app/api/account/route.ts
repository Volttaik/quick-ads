import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody, rateLimit, clientKey } from '@/lib/api';
import { destroySession, findUserById, getSessionUser, verifyPassword } from '@/lib/auth/session';
import { transaction } from '@/lib/db/client';

export const runtime = 'nodejs';

const schema = z.object({ password: z.string().min(1, 'Enter your password to confirm deletion.') });

export async function DELETE(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const sessionUser = await getSessionUser();
    if (!sessionUser) throw new ApiError(401, 'Sign in to delete your account.');
    rateLimit(clientKey(request, `account-delete:${sessionUser.id}`), 5, 60 * 60 * 1000);
    const input = await parseBody(request, schema);
    const user = await findUserById(sessionUser.id);
    if (!user || !(await verifyPassword(input.password, user.password_hash))) {
      throw new ApiError(403, 'That password is incorrect.');
    }

    await transaction(async (tx) => {
      const campaigns = await tx.execute({ sql: 'SELECT id FROM campaigns WHERE owner_id = ?', args: [user.id] });
      for (const campaign of campaigns.rows) {
        const id = String(campaign.id);
        await tx.execute({ sql: 'DELETE FROM distribution_logs WHERE campaign_id = ?', args: [id] });
        await tx.execute({ sql: 'DELETE FROM campaign_destinations WHERE campaign_id = ?', args: [id] });
      }
      await tx.execute({ sql: 'DELETE FROM campaigns WHERE owner_id = ?', args: [user.id] });
      await tx.execute({ sql: 'DELETE FROM reviews WHERE owner_id = ?', args: [user.id] });
      await tx.execute({ sql: 'DELETE FROM advertisement_media WHERE advertisement_id IN (SELECT id FROM advertisements WHERE owner_id = ?)', args: [user.id] });
      await tx.execute({ sql: 'DELETE FROM advertisements WHERE owner_id = ?', args: [user.id] });
      await tx.execute({ sql: 'DELETE FROM users WHERE id = ?', args: [user.id] });
    });
    await destroySession();
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
