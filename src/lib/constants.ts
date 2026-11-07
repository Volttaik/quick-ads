// Advertising categories offered when creating an advertisement and used by
// the WhatsApp discovery flow. Kept explicit so discovery filters and the
// website form cannot drift apart.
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

export const CALLS_TO_ACTION = ['Chat on WhatsApp', 'Order now', 'Book now', 'Get tickets'] as const;

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
