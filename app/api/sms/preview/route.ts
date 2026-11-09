import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, assertSameOrigin, errorResponse, json, parseBody } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { advertisementPublicLink } from '@/lib/db/public-link';
import { estimateCampaign } from '@/lib/db/submissions';
import { countEligibleContacts } from '@/lib/db/contacts';
import { campaignAudience } from '@/lib/db/campaign-audience';
import { getSmsSettings } from '@/lib/db/sms-settings';
import { PACKAGE_CODES, getPackage } from '@/lib/packages';
import { publicAdvertisementPath } from '@/lib/public-url';
import { previewSlug } from '@/lib/slugs';
import { SMS_MAX_GSM_CHARACTERS, SMS_MAX_PAGES, SMS_MAX_UNICODE_CHARACTERS } from '@/lib/sms/segments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  businessName: z.string().max(60).optional(),
  title: z.string().max(200).default(''),
  message: z.string().max(2000).default(''),
  smsMessage: z.string().max(400).default(''),
  websiteUrl: z.string().max(300).optional(),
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
    // How the purchased quantity will be filled: the advertiser's own contacts
    // first, then the shared network. Aggregate counts only — never numbers.
    const audience = await campaignAudience({
      ownerId: user.id,
      quantity: selected ? selected.targetReach : recipients,
    });

    // The link is generated the same way it will be on save: the advertiser's
    // handle plus a slug from the title, so the preview is the real URL shape.
    const adUrl = input.advertisementId
      ? await advertisementPublicLink(input.advertisementId)
      : publicAdvertisementPath({
          id: '',
          username: user.username || 'your-business',
          slug: previewSlug(input.title),
        });

    const estimate = estimateCampaign({
      businessName: input.businessName || user.business || user.name,
      adUrl,
      websiteUrl: input.websiteUrl,
      smsMessage: input.smsMessage,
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
        maxPages: SMS_MAX_PAGES,
        maxCharacters:
          estimate.encoding === 'unicode' ? SMS_MAX_UNICODE_CHARACTERS : SMS_MAX_GSM_CHARACTERS,
      },
      pricing: {
        recipients: estimate.recipients,
        eligibleRecipients: recipients,
        priceKobo: selected ? Math.round(selected.price * 100) : 0,
        packageName: selected?.name || '',
      },
      audience: {
        quantity: audience.quantity,
        personal: audience.personal,
        network: audience.network,
        total: audience.total,
        shortfall: audience.shortfall,
        personalAvailable: audience.personalAvailable,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
