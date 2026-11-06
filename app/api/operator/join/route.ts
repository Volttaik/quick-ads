import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, clientKey, errorResponse, json, parseBody, rateLimit } from '@/lib/api';
import { requireOperator } from '@/lib/auth/operator';
import { joinServiceGroup, serviceIsConfigured } from '@/lib/ad-service/client';
import { createGroup, findGroupByInvite, recordGroupJoin } from '@/lib/db/contacts';

export const runtime = 'nodejs';

const schema = z.object({ command: z.string().trim().min(1).max(500) });

function parseJoinCommand(command: string) {
  const match = /^\/join\s+(\S+)$/i.exec(command.trim());
  if (!match) throw new ApiError(422, 'Use /join followed by a WhatsApp group invitation link.');
  let url: URL;
  try {
    url = new URL(match[1]);
  } catch {
    throw new ApiError(422, 'That is not a valid invitation link.');
  }
  if (!/^(www\.)?chat\.whatsapp\.com$/i.test(url.hostname) || !/^\/[A-Za-z0-9_-]+$/.test(url.pathname)) {
    throw new ApiError(422, 'Use a chat.whatsapp.com group invitation link.');
  }
  return { inviteUrl: url.toString(), code: url.pathname.split('/').filter(Boolean).pop() || '' };
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await requireOperator();
    rateLimit(clientKey(request, `operator-join:${user.id}`), 10, 60 * 60 * 1000);
    if (!serviceIsConfigured()) throw new ApiError(503, 'The Ad Service is not configured.');

    const { command } = await parseBody(request, schema);
    const { inviteUrl, code } = parseJoinCommand(command);
    const existing = await findGroupByInvite(user.id, inviteUrl);
    const group = existing || (await createGroup(user.id, {
      name: `WhatsApp group ${code}`.slice(0, 160),
      inviteUrl,
      isApproved: false,
      allowsPromotions: false,
    }));

    try {
      const result = await joinServiceGroup(inviteUrl);
      const updated = await recordGroupJoin(user.id, group.id, {
        whatsappGroupId: result.whatsappGroupId,
        name: result.name,
        memberCount: result.memberCount,
        status: result.status,
      });
      return json({ group: updated, message: `Joined “${updated.name}”. Enable approval and promotions only if the group permits advertising.` });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The Ad Service could not join that group.';
      const status = /restrict|admin|approval/i.test(message) ? 'restricted' : 'invalid';
      const updated = await recordGroupJoin(user.id, group.id, { status, error: message.slice(0, 1000) });
      return json({ group: updated, message: `Join failed: ${message}` });
    }
  } catch (error) {
    return errorResponse(error);
  }
}
