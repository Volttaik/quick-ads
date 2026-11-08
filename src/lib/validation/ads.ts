import { z } from 'zod';
import { PACKAGE_CODES } from '@/lib/packages';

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

const image = z.object({
  key: z.string().min(1, 'Upload an advertisement image'),
  type: z.literal('image'),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  size: z.number().int().positive().max(10 * 1024 * 1024, 'Images must be 10 MB or smaller'),
});

export const adInputSchema = z.object({
  title: z.string().trim().min(3, 'Give your advertisement a title').max(140),
  message: z.string().trim().min(10, 'Add at least 10 characters').max(3000),
  businessName: z.string().trim().max(60).optional().default(''),
  category: z.string().trim().min(1).max(60).optional().default('General Products & Services'),
  contactPhone,
  websiteUrl: optionalUrl,
  instagramUrl: optionalUrl,
  facebookUrl: optionalUrl,
  otherSocialUrl: optionalUrl,
  media: image.optional(),
  packageCode: z.enum(PACKAGE_CODES).optional(),
  draft: z.boolean().optional(),
  freeAdStandingId: z.string().uuid().optional(),
});

export const adUpdateSchema = adInputSchema;

