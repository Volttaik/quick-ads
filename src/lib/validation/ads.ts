import { z } from 'zod';

const optionalUrl = z.union([z.string().trim().url('Enter a valid URL'), z.literal('')]).optional();

export const adInputSchema = z.object({
  title: z.string().trim().min(3, 'Give your ad a title').max(140),
  description: z.string().trim().min(10, 'Add at least 10 characters').max(3000),
  category: z.string().trim().min(1, 'Choose a category').max(80),
  price: z.number().nonnegative('Enter a valid price').max(1_000_000_000),
  budget: z.number().min(0).max(10_000_000),
  audience: z.array(z.string().trim().min(1)).min(1, 'Pick at least one audience').max(20),
  cta: z.string().trim().min(1).max(80),
  endsAt: z.string().optional(),
  advertiserName: z.string().trim().max(120).optional(),
  contactPhone: z.string().trim().max(30).optional(),
  whatsapp: z.string().trim().max(30).optional(),
  websiteUrl: optionalUrl,
  groupInviteUrl: z.union([z.string().trim().url('Enter a valid group invitation URL'), z.literal('')]).optional(),
  media: z
    .object({
      key: z.string().min(1),
      type: z.enum(['image', 'video']),
      mimeType: z.string().min(1),
      size: z.number().int().positive(),
    })
    .optional(),
  status: z.enum(['draft', 'pending']).default('pending'),
});
