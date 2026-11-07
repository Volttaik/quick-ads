import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, errorResponse, json } from '@/lib/api';
import { verifyInternalRequest } from '@/lib/security/hmac';
import { getConversation, updateConversation } from '@/lib/db/conversations';
import { DISCOVERY_CATEGORIES } from '@/lib/constants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const presentedAd = z.object({
  id: z.string().min(1).max(80),
  title: z.string().max(200).optional(),
  category: z.string().max(80).optional(),
  contactPhone: z.string().max(30).optional(),
  websiteUrl: z.string().max(300).optional(),
  presentedAt: z.string().max(40).optional(),
});

const schema = z.object({
  phone: z.string().min(8).max(20),
  state: z.enum(['idle', 'menu', 'interests', 'search', 'discovering']).optional(),
  interests: z.array(z.enum(DISCOVERY_CATEGORIES)).max(9).optional(),
  lastIntent: z.string().max(80).optional(),
  lastSearch: z.string().max(80).optional(),
  lastCategories: z.array(z.enum(DISCOVERY_CATEGORIES)).max(9).optional(),
  presentedAds: z
    .array(presentedAd)
    .max(20)
    .transform((items) =>
      items.map((item) => ({
        id: item.id,
        title: item.title || '',
        category: item.category || '',
        contactPhone: item.contactPhone || '',
        websiteUrl: item.websiteUrl || '',
        presentedAt: item.presentedAt || '',
      })),
    )
    .optional(),
  markFallback: z.boolean().optional(),
  markMenu: z.boolean().optional(),
  markAbout: z.boolean().optional(),
  markAdvertise: z.boolean().optional(),
  markGreeting: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    verifyInternalRequest(request, rawBody);
    const parsed = schema.safeParse(JSON.parse(rawBody || '{}'));
    if (!parsed.success) throw new ApiError(422, 'A valid conversation update is required.');
    const { phone, ...update } = parsed.data;
    const conversation = await getConversation(phone);
    if (Object.keys(update).length === 0) return json({ conversation });
    return json({ conversation: await updateConversation(phone, update) });
  } catch (error) {
    return errorResponse(error);
  }
}
