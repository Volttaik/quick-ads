import type { PackageCode } from '@/lib/packages';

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

/** SMS delivery lifecycle, in provider order. */
export type SmsMessageStatus =
  | 'queued'
  | 'submitting'
  | 'submitted'
  | 'accepted'
  | 'delivered'
  /** The provider outcome could not be proven; never retried in case it was accepted. */
  | 'unknown'
  | 'failed'
  | 'rejected'
  | 'skipped'
  | 'duplicate';

export type SubmissionSummary = {
  total?: number;
  /** Submitted to the provider (includes accepted and delivered). */
  sent?: number;
  delivered?: number;
  failed?: number;
  pending?: number;
  /** Provider acceptance unproven (timeout); parked for reconciliation. */
  unknown?: number;
  skipped?: number;
  /** Package distribution target for this campaign, when one applies. */
  target?: number;
  /** Unique recipients actually reached by the provider. */
  uniqueReached?: number;
  /** Target minus genuine unique reach; recorded, never invented. */
  shortfall?: number;
  /** SMS pages billed for this campaign. */
  pages?: number;
  /** Actual provider cost in kobo. */
  costKobo?: number;
  /** Delivered / submitted, as a percentage. */
  deliveryRate?: number;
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
  /** Recipients still queued for a later batch (not a future delivery date). */
  dailyQuota?: number;
  /** Latest 100-recipient batch claimed for this campaign. */
  currentBatch?: number;
  /** Maximum recipients in one batch. */
  batchSize?: number;
  /** When the latest batch was claimed. */
  lastBatchAt?: string | null;
  /** When the next batch becomes due; ~60 seconds after the last one. */
  nextBatchAt?: string | null;
  /** Rough seconds to finish the remaining target at one batch per minute. */
  estimatedRemainingSeconds?: number;
};

export type CampaignRecipient = {
  name: string;
  /** Masked international number; raw numbers never leave the server. */
  maskedPhone: string;
  status: SmsMessageStatus;
  sentAt: string | null;
  deliveredAt: string | null;
  pages: number;
  clicked: boolean;
};

export type CampaignDay = {
  date: string;
  label: string;
  sent: number;
  delivered: number;
  failed: number;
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
  failed: number;
  pending: number;
  /** Provider acceptance could not be proven; not retried. */
  unknown: number;
  /** Total SMS pages consumed by the campaign. */
  pages: number;
  /** Actual provider cost in kobo. */
  costKobo: number;
  /** Delivered / submitted, as a percentage. */
  deliveryRate: number;
  clicks: number;
  /** Eligible audience not yet reached and currently inside frequency limits. */
  eligibleRemaining: number;
  /** Next scheduled queue time, when the worker has a future batch. */
  nextBatchAt: string | null;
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

export type AdMediaKind = 'image' | 'video';

/** One image or video attached to an advertisement, in display order. */
export type AdMedia = {
  id: string;
  kind: AdMediaKind;
  /** Storage object key, used to keep existing media when editing. */
  key: string;
  url: string;
  mimeType: string;
  size: number;
};

/** A creative the browser has already uploaded to storage. */
export type AdMediaInput = {
  key: string;
  type: AdMediaKind;
  mimeType: string;
  size: number;
};

export type Profile = {
  id: string;
  name: string;
  email: string;
  /** Public advertiser handle used in advertisement links. */
  username?: string;
  phone: string;
  business: string;
  bio: string;
  location: string;
  whatsapp: string;
  avatar: string;
  /** True only for the platform owner address configured in ADMIN_EMAILS. */
  isAdmin?: boolean;
};

export type Ad = {
  id: string;
  title: string;
  /** Long copy shown on the public advertisement page. */
  message: string;
  /** Short copy sent to recipients by SMS; empty uses the built-in intro. */
  smsMessage: string;
  /** Advertiser name shown in the SMS introduction and public page. */
  businessName: string;
  /** Readable identifier used in the public link. */
  slug: string;
  /** Advertiser handle used in the public link. */
  username: string;
  /** Public, logged-out landing page for this advertisement. */
  publicUrl: string;
  /** Every image and video attached to this advertisement, in display order. */
  media: AdMedia[];
  /** True when this campaign was paid for with a Free Ad Standing. */
  compensationApplied: boolean;
  /** Deduplicated public landing-page views. */
  views: number;
  category: string;
  /** Readable status derived from the submission lifecycle. */
  status: AdStatus;
  /** Distribution state owned by the SMS worker, not the advertiser. */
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
  /** Distribution performance reported by the SMS provider. */
  sentCount: number;
  deliveredCount: number;
  failedCount: number;
  pendingCount: number;
  /** SMS pages consumed. */
  pages: number;
  /** Actual provider cost in kobo. */
  costKobo: number;
  /** Delivered / submitted, as a percentage. */
  deliveryRate: number;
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
  /** Long copy for the public advertisement page. */
  message: string;
  /** Short SMS copy; must still fit in two pages once composed. */
  smsMessage?: string;
  /** Business or sender name used in the message and public page. */
  businessName?: string;
  category?: string;
  contactPhone: string;
  websiteUrl?: string;
  instagramUrl?: string;
  facebookUrl?: string;
  otherSocialUrl?: string;
  /** Uploaded images and videos, in the order they should be displayed. */
  media?: AdMediaInput[];
  /** Advertising package purchased for this campaign. */
  packageCode?: PackageCode;
  /** Saves the advertisement without queueing it for distribution. */
  draft?: boolean;
  /** Consumes a claimed Free Ad Standing instead of starting a payment. */
  freeAdStandingId?: string;
};

export type CompensationStanding = {
  id: string;
  status: 'available' | 'redeemed' | 'void' | 'review';
  originalOrderId: string;
  originalAdvertisementId: string;
  originalTitle: string;
  packageCode: string;
  packageName: string;
  packagePriceKobo: number;
  targetReach: number;
  durationDays: number;
  replacementAdvertisementId: string | null;
  claimedAt: string | null;
  redeemedAt: string | null;
  reviewNote: string;
};

export type CompensationSummary = {
  eligible: boolean;
  eligibleCount: number;
  available: CompensationStanding | null;
  /** Every unspent paid-campaign credit, one per qualifying purchase. */
  availableCount: number;
  availableStandings: CompensationStanding[];
  redeemed: CompensationStanding | null;
  reviewRequired: boolean;
  reviewNote: string;
  message: string;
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
  totalFailed: number;
  totalPending: number;
  totalRecipients: number;
  totalPages: number;
  totalCostKobo: number;
  deliveryRate: number;
  activity: { day: string; submitted: number; published: number }[];
  recentSubmissions: Ad[];
};

export type UserPreferences = {
  viewMilestones: boolean;
  newReviews: boolean;
  lowBalance: boolean;
  weeklySummary: boolean;
  autoPause: boolean;
  /** True once the guided tour was finished or skipped on this account. */
  onboardingCompleted: boolean;
};
