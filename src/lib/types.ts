export type AdStatus =
  | 'awaiting_payment'
  | 'pending'
  | 'processing'
  | 'published'
  | 'failed'
  | 'cancelled'
  | 'draft';

export type PaymentStatus = 'pending' | 'successful' | 'failed' | 'abandoned';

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
  /** Package distribution target for this campaign, when one applies. */
  target?: number;
  /** Unique recipients actually reached by the service. */
  uniqueReached?: number;
  /** Target minus genuine unique reach; recorded, never invented. */
  shortfall?: number;
};

export type CampaignStatus =
  | 'scheduled'
  | 'active'
  | 'completed'
  | 'expired'
  | 'failed'
  | 'cancelled';

/** Compact campaign numbers shown on an advertisement card. */
export type AdCampaign = {
  status: CampaignStatus | null;
  startsAt: string | null;
  endsAt: string | null;
  durationDays: number;
  targetReach: number;
  uniqueReached: number;
  remaining: number;
  sentToday: number;
  progress: number;
  shortfall: number;
  /** Current daily slice calculated from the remaining target and days left. */
  dailyQuota?: number;
};

export type CampaignRecipient = {
  name: string;
  avatarUrl: string;
  status: 'sent' | 'delivered' | 'read' | 'failed' | 'skipped';
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  clicked: boolean;
};

export type CampaignDay = {
  date: string;
  label: string;
  sent: number;
  delivered: number;
  read: number;
  clicks: number;
};

export type CampaignTimelineEvent = {
  type: string;
  at: string;
  title: string;
  description: string;
};

export type CampaignReport = {
  campaign: AdCampaign;
  packageName: string;
  sentToday: number;
  sentYesterday: number;
  totalSent: number;
  delivered: number;
  read: number;
  clicks: number;
  /** null means WhatsApp does not expose the metric; it is not zero. */
  statusViews: number | null;
  /** Approved audience not yet reached and currently inside frequency limits. */
  eligibleRemaining: number;
  /** Next scheduled queue time, when the bot has a future batch. */
  nextBatchAt: string | null;
  channels: { recipients: number; groups: number; status: number };
  daily: CampaignDay[];
  timeline: CampaignTimelineEvent[];
  recipients: {
    items: CampaignRecipient[];
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
  };
  timezone: string;
  generatedAt: string;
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
  category: string;
  /** Readable status derived from the submission lifecycle. */
  status: AdStatus;
  /** Distribution state owned by the WhatsApp service, not the advertiser. */
  submissionStatus: SubmissionStatus | 'draft';
  /** True while the advertiser has paused distribution. */
  paused: boolean;
  /** When distribution was paused; null when the advertisement is running. */
  pausedAt: string | null;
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
  /** Individual sends recorded today (UTC). */
  sentToday: number;
  /** Genuine tracked advertisement clicks. */
  clicks: number;
  /** Scheduled campaign window and progress. */
  campaign: AdCampaign | null;
  /** Selected package and the payment that unlocked distribution. */
  paymentStatus: PaymentStatus | null;
  paymentReference: string;
  package: {
    code: string;
    name: string;
    price: number;
    amountKobo: number;
    currency: string;
    targetReach: number;
    durationDays: number;
  } | null;
  paidAt: string | null;
  paymentVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdInput = {
  title: string;
  message: string;
  category?: string;
  contactPhone: string;
  websiteUrl?: string;
  instagramUrl?: string;
  facebookUrl?: string;
  otherSocialUrl?: string;
  media?: { key: string; type: 'image'; mimeType: string; size: number };
  /** Advertising package purchased for this campaign. */
  packageCode?: 'small' | 'medium' | 'mega';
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
  awaitingPaymentAds: number;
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
