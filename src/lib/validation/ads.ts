import { z } from 'zod';
import { PACKAGE_CODES } from '@/lib/packages';
import {
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  MAX_IMAGES_PER_AD,
  MAX_MEDIA_PER_AD,
  MAX_VIDEO_BYTES,
  MAX_VIDEOS_PER_AD,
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

const mediaItem = z
  .object({
    key: z.string().trim().min(1, 'Upload a file before saving.').max(400),
    type: z.enum(['image', 'video']),
    mimeType: z.string().trim().min(1).max(120),
    size: z.number().int().positive().max(MAX_VIDEO_BYTES, 'Each video must be 50 MB or smaller'),
    altText: z.string().trim().max(160).optional().default(''),
    width: z.number().int().positive().max(20_000).optional(),
    height: z.number().int().positive().max(20_000).optional(),
    durationSeconds: z.number().nonnegative().max(86_400).optional(),
  })
  .superRefine((value, ctx) => {
    const imageMime = (IMAGE_TYPES as readonly string[]).includes(value.mimeType);
    const videoMime = (VIDEO_TYPES as readonly string[]).includes(value.mimeType);
    if (value.type === 'image') {
      if (!imageMime) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mimeType'], message: 'Use a JPEG, PNG or WebP image.' });
      }
      if (value.size > MAX_IMAGE_BYTES) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['size'], message: 'Images must be 10 MB or smaller.' });
      }
    }
    if (value.type === 'video') {
      if (!videoMime) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mimeType'], message: 'Use an MP4, MOV or WebM video.' });
      }
      if (value.size > MAX_VIDEO_BYTES) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['size'], message: 'Each video must be 50 MB or smaller.' });
      }
    }
    if (!imageMime && !videoMime) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mimeType'], message: 'Use a supported image or video file.' });
    }
  });

const media = z
  .array(mediaItem)
  .max(MAX_MEDIA_PER_AD, `Add up to ${MAX_MEDIA_PER_AD} media files per advertisement.`)
  .superRefine((items, ctx) => {
    const images = items.filter((item) => item.type === 'image').length;
    const videos = items.filter((item) => item.type === 'video').length;
    if (images > MAX_IMAGES_PER_AD) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Add up to ${MAX_IMAGES_PER_AD} images.` });
    }
    if (videos > MAX_VIDEOS_PER_AD) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Add up to ${MAX_VIDEOS_PER_AD} videos.` });
    }
    if (new Set(items.map((item) => item.key)).size !== items.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'The same uploaded file cannot be added twice.' });
    }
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
  media: media.optional(),
  packageCode: z.enum(PACKAGE_CODES).optional(),
  draft: z.boolean().optional(),
  freeAdStandingId: z.string().uuid().optional(),
});

export const adUpdateSchema = adInputSchema;
