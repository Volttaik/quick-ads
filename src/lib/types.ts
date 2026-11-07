export type AdStatus = 'pending' | 'processing' | 'published' | 'failed' | 'cancelled' | 'draft';

export type SubmissionStatus = AdStatus;

export type SubmissionDestination = {
  address: string;
  type: 'recipient' | 'group' | 'status';
  status: 'sent' | 'delivered' | 'read' | 'failed' | 'skipped';
  messageId?: string;
  error?: string;
};

export type SubmissionSummary = {
  total?: number;
  sent?: number;
  delivered?: number;
  read?: number;
  statusViews?: number;
  reached?: number;
  failed?: number;
  skipped?: number;
  destinations?: SubmissionDestination[];
};

export type Profile = {
  id: string;
  name: string;
  email: string;
  phone: string;
  business: string;
  bio: string;
  location: string;
  whatsapp: string;
  avatar: string;
};

export type Ad = {
  id: string;
  title: string;
  message: string;
  /** Readable status derived from the submission lifecycle. */
  status: AdStatus;
  /** Distribution state owned by the WhatsApp service, not the advertiser. */
  submissionStatus: SubmissionStatus | 'draft';
  submittedAt: string | null;
  processingStartedAt: string | null;
  completedAt: string | null;
  submissionError: string;
  distribution: SubmissionSummary;
  thumbnail: string;
  mediaType: 'image' | 'video';
  mediaUrl?: string;
  mediaKey?: string;
  contactPhone: string;
  websiteUrl: string;
  instagramUrl: string;
  facebookUrl: string;
  otherSocialUrl: string;
  /** Distribution performance reported by the WhatsApp service. */
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  statusViews: number;
  reachedCount: number;
  createdAt: string;
  updatedAt: string;
};

export type AdInput = {
  title: string;
  message: string;
  contactPhone: string;
  websiteUrl?: string;
  instagramUrl?: string;
  facebookUrl?: string;
  otherSocialUrl?: string;
  media?: { key: string; type: 'image'; mimeType: string; size: number };
  /** Saves the advertisement without queueing it for distribution. */
  draft?: boolean;
};

export type Review = {
  id: string;
  adId: string;
  adTitle?: string;
  name: string;
  rating: number;
  text: string;
  date: string;
  reply?: string;
};

export type AppNotification = {
  id: string;
  title: string;
  body: string;
  time: string;
  read: boolean;
  kind: 'views' | 'review' | 'system' | 'campaign' | 'billing';
};

export type DashboardStats = {
  totalAds: number;
  pendingAds: number;
  processingAds: number;
  publishedAds: number;
  failedAds: number;
  cancelledAds: number;
  totalSent: number;
  totalDelivered: number;
  totalRead: number;
  totalStatusViews: number;
  totalReached: number;
  activity: { day: string; submitted: number; published: number }[];
  recentSubmissions: Ad[];
};

export type UserPreferences = {
  viewMilestones: boolean;
  newReviews: boolean;
  lowBalance: boolean;
  weeklySummary: boolean;
  autoPause: boolean;
};
