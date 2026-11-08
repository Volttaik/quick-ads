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

/** Per-file limits. The video limit applies to each video, not to the sum. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

/** Maximum number of images and videos attached to one advertisement. */
export const MAX_MEDIA_ITEMS = 12;

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
