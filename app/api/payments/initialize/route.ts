import { type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  ApiError,
  assertSameOrigin,
  clientKey,
  errorResponse,
  json,
  parseBody,
  rateLimit,
} from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { requireDeliverablePhone } from '@/lib/db/launch-guard';
import { startPayment } from '@/lib/db/payments';
import { PACKAGE_CODES } from '@/lib/packages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  adId: z.string().uuid(),
  packageCode: z.enum(PACKAGE_CODES).optional(),
});

/** Creates/reuses the campaign order and starts a Paystack checkout. */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to pay for this campaign.');
    // Checked before checkout so nobody pays for a campaign that cannot launch.
    await requireDeliverablePhone(user.id);
    rateLimit(clientKey(request, 'payments'), 20, 10 * 60 * 1000);

    const input = await parseBody(request, schema);
    const appUrl = (process.env.APP_URL?.trim() || request.nextUrl.origin).replace(/\/$/, '');
    const result = await startPayment({
      ownerId: user.id,
      advertisementId: input.adId,
      packageCode: input.packageCode,
      callbackUrl: `${appUrl}/app/payments/callback`,
    });

    return json({
      payment: {
        reference: result.reference,
        authorizationUrl: result.authorizationUrl,
        accessCode: result.accessCode,
        amount: Number(result.order.amount_kobo) / 100,
        currency: result.order.currency,
        package: result.package,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
