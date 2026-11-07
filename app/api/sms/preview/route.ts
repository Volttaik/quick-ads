import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { estimateCampaign } from '@/lib/db/submissions';
import { countEligibleContacts } from '@/lib/db/contacts';
import { getSmsSettings } from '@/lib/db/sms-settings';
import { getPackage } from '@/lib/packages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  title: z.string().max(200).default(''),
  message: z.string().max(2000).default(''),
  websiteUrl: z.string().max(500).optional(),
  contactPhone: z.string().max(40).optional(),
  packageCode: z.enum(['small', 'medium', 'mega']).optional(),
  advertisementId: z.string().uuid().optional(),
});

/**
 * Exact SMS preview for the copy the customer is writing: real page count and
 * provider cost, plus the current eligible-recipient count. No recipient-level
 * data is returned.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to preview your SMS.');
    const input = await parseBody(request, schema);
    const settings = await getSmsSettings();
    const selected = input.packageCode ? getPackage(input.packageCode) : null;
    const recipients = await countEligibleContacts(input.advertisementId);

    // Without a package we preview at the smallest catalogue price so the
    // customer can see the per-page cost before choosing.
    const priceKobo = selected ? Math.round(selected.price * 100) : 0;
    const estimate = estimateCampaign({
      title: input.title || '',
      message: input.message || '',
      websiteUrl: input.websiteUrl,
      contactPhone: input.contactPhone,
      senderId: settings.senderId,
      recipients: selected ? selected.targetReach : recipients,
      priceKobo,
      costPerPageKobo: settings.costPerPageKobo,
    });

    return json({
      sms: {
        body: estimate.body,
        encoding: estimate.encoding,
        characters: estimate.characters,
        pages: estimate.pages,
        unicode: estimate.unicode,
        remainingOnPage: estimate.remainingOnPage,
      },
      pricing: {
        costPerPageKobo: settings.costPerPageKobo,
        recipients: estimate.recipients,
        eligibleRecipients: recipients,
        priceKobo,
        estimatedCostKobo: estimate.estimatedCostKobo,
        estimatedProfitKobo: estimate.estimatedProfitKobo,
        marginPercent: estimate.marginPercent,
        packageName: selected?.name || '',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
