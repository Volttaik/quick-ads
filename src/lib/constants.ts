// Advertising categories offered when creating an SMS advertisement. Kept
// explicit so reporting filters and the website form cannot drift apart.
export const DISCOVERY_CATEGORIES = [
  'Phones & Electronics',
  'Cars & Vehicles',
  'Fashion & Clothing',
  'Music & Entertainment',
  'Property & Accommodation',
  'Jobs & Opportunities',
  'Food & Restaurants',
  'Education',
  'General Products & Services',
] as const;

export const CATEGORIES = [
  'Food & Drinks',
  'Fashion',
  'Beauty',
  'Electronics',
  'Home',
  'Services',
  'Events',
] as const;

export const AUDIENCES = [
  'Lagos',
  'Abuja',
  'Port Harcourt',
  'Ibadan',
  'Students',
  'Parents',
  'Small business',
] as const;

export const CALLS_TO_ACTION = ['Call now', 'Order now', 'Book now', 'Get tickets'] as const;

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** Per-video limit. This is not a combined upload cap. */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_IMAGES_PER_AD = 10;
export const MAX_VIDEOS_PER_AD = 5;
export const MAX_MEDIA_PER_AD = MAX_IMAGES_PER_AD + MAX_VIDEOS_PER_AD;

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
