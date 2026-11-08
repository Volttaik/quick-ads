import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { getPreferences, markOnboardingSeen, updatePreferences } from '@/lib/db/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  viewMilestones: z.boolean().optional(),
  newReviews: z.boolean().optional(),
  lowBalance: z.boolean().optional(),
  weeklySummary: z.boolean().optional(),
  autoPause: z.boolean().optional(),
  /** Records that the guided tour was finished or skipped. */
  onboarding: z.enum(['completed', 'skipped']).optional(),
});

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to view settings.');
    return json({ preferences: await getPreferences(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to update settings.');
    const { onboarding, ...input } = await parseBody(request, schema);
    if (onboarding) await markOnboardingSeen(user.id, onboarding);
    return json({ preferences: await updatePreferences(user.id, input) });
  } catch (error) {
    return errorResponse(error);
  }
}
