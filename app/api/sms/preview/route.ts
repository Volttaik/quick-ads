import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { estimateCampaign } from '@/lib/db/submissions';
import { countEligibleContacts } from '@/lib/db/contacts';
import { getSmsSettings } from '@/lib/db/sms-settings';
import { PACKAGE_CODES, getPackage } from '@/lib/packages';
import { appBaseUrl, advertisementPublicUrl } from '@/lib/public-url';
import { getAdvertisementPublicLink } from '@/lib/db/public-links';
import { slugify } from '@/lib/identity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  businessName: z.string().max(60).optional(),
  websiteUrl: z.string().max(300).optional(),
  title: z.string().max(200).default(''),
  message: z.string().max(2000).default(''),
  packageCode: z.enum(PACKAGE_CODES).optional(),
  advertisementId: z.string().uuid().optional(),
});

/**
 * Exact message preview for the copy the customer is writing: the real page
 * count, the public advertisement link and the current eligible-recipient
 * count. Provider cost remains an internal figure and is not sent to ordinary
 * advertisers.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, 'Sign in to preview your message.');
    const input = await parseBody(request, schema);
    const settings = await getSmsSettings();
    const selected = input.packageCode ? getPackage(input.packageCode) : null;
    const recipients = await countEligibleContacts(input.advertisementId);

    const adUrl = input.advertisementId
      ? await getAdvertisementPublicLink(input.advertisementId)
      : advertisementPublicUrl(
          user.username,
          slugify(input.title || 'your-advertisement', 'your-advertisement', 72),
        );

    const estimate = estimateCampaign({
      businessName: input.businessName || user.business || user.name,
      websiteUrl: input.websiteUrl,
      adUrl,
      recipients: selected ? selected.targetReach : recipients,
      priceKobo: selected ? Math.round(selected.price * 100) : 0,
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
        publicUrl: adUrl,
      },
      pricing: {
        recipients: estimate.recipients,
        eligibleRecipients: recipients,
        priceKobo: selected ? Math.round(selected.price * 100) : 0,
        packageName: selected?.name || '',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
