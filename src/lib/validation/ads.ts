import { z } from 'zod';
import { PACKAGE_CODES } from '@/lib/packages';
import {
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  MAX_MEDIA_ITEMS,
  MAX_VIDEO_BYTES,
  VIDEO_TYPES,
} from '@/lib/constants';

const optionalUrl = z
  .union([z.string().trim().url('Enter a valid URL'), z.literal('')])
  .optional()
  .default('');

/** Normalizes local numbers to E.164 digits and keeps explicit international numbers. */
export function normalizePhone(value: string) {
  const trimmed = value.trim();
  let digits = trimmed.replace(/\D/g, '');
  if (!trimmed.startsWith('+')) {
    if (digits.length === 11 && digits.startsWith('0')) digits = `234${digits.slice(1)}`;
    else if (digits.length === 10 && /^[789]/.test(digits)) digits = `234${digits}`;
  }
  return digits;
}

const contactPhone = z
  .string()
  .trim()
  .min(1, 'Enter the phone number interested recipients can use to contact the advertiser')
  .transform(normalizePhone)
  .refine((value) => /^[1-9]\d{7,14}$/.test(value), 'Enter a valid phone number, including the country code');

const mediaKey = z.string().trim().min(1).max(400);

/**
 * One uploaded creative. The type and size limits are enforced again on the
 * server, so a crafted request cannot attach an oversized video or a file the
 * browser was never authorised to upload.
 */
const mediaItem = z.discriminatedUnion('type', [
  z.object({
    key: mediaKey,
    type: z.literal('image'),
    mimeType: z.enum(IMAGE_TYPES),
    size: z.number().int().positive().max(MAX_IMAGE_BYTES, 'Images must be 10 MB or smaller'),
  }),
  z.object({
    key: mediaKey,
    type: z.literal('video'),
    mimeType: z.enum(VIDEO_TYPES),
    size: z.number().int().positive().max(MAX_VIDEO_BYTES, 'Each video must be 50 MB or smaller'),
  }),
]);

export const adInputSchema = z.object({
  title: z.string().trim().min(3, 'Give your advertisement a title').max(140),
  /** Long copy shown only on the public advertisement page. */
  message: z.string().trim().min(10, 'Add at least 10 characters').max(3000),
  /** Short copy sent as the SMS itself; the two-page cap is checked on save. */
  smsMessage: z.string().trim().max(400, 'Keep the SMS text short').optional(),
  businessName: z.string().trim().max(60).optional().default(''),
  category: z.string().trim().min(1).max(60).optional().default('General Products & Services'),
  contactPhone,
  websiteUrl: optionalUrl,
  instagramUrl: optionalUrl,
  facebookUrl: optionalUrl,
  otherSocialUrl: optionalUrl,
  media: z
    .array(mediaItem)
    .max(MAX_MEDIA_ITEMS, `Add no more than ${MAX_MEDIA_ITEMS} images and videos`)
    .optional(),
  packageCode: z.enum(PACKAGE_CODES).optional(),
  draft: z.boolean().optional(),
  freeAdStandingId: z.string().uuid().optional(),
});

export const adUpdateSchema = adInputSchema;
