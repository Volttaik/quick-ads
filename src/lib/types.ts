export type AdStatus = 'active' | 'paused' | 'pending' | 'draft' | 'ended' | 'archived';
export type CampaignStatus = 'queued' | 'running' | 'paused' | 'completed' | 'cancelled' | 'failed';
export type DestinationStatus = 'pending' | 'processing' | 'sent' | 'delivered' | 'failed' | 'skipped';
export type ConsentStatus = 'pending' | 'subscribed' | 'unsubscribed';
export type GroupStatus = 'invited' | 'joined' | 'left' | 'restricted' | 'invalid';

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
  description: string;
  category: string;
  price: number;
  status: AdStatus;
  thumbnail: string;
  mediaType: 'video' | 'image';
  mediaUrl?: string;
  mediaKey?: string;
  views: number;
  clicks: number;
  shares: number;
  groups: number;
  budget: number;
  spent: number;
  createdAt: string;
  updatedAt: string;
  endsAt: string;
  rating: number;
  audience: string[];
  cta: string;
  advertiserName: string;
  contactPhone: string;
  whatsapp: string;
  websiteUrl: string;
  groupInviteUrl: string;
};

export type AdInput = {
  title: string;
  description: string;
  category: string;
  price: number;
  budget: number;
  audience: string[];
  cta: string;
  endsAt?: string;
  advertiserName?: string;
  contactPhone?: string;
  whatsapp?: string;
  websiteUrl?: string;
  groupInviteUrl?: string;
  media?: { key: string; type: 'image' | 'video'; mimeType: string; size: number };
  status?: 'draft' | 'pending';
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
  kind: 'views' | 'review' | 'billing' | 'system' | 'campaign';
};

export type Campaign = {
  id: string;
  adId: string;
  adTitle?: string;
  status: CampaignStatus;
  total: number;
  pending: number;
  processing: number;
  sent: number;
  delivered: number;
  failed: number;
  skipped: number;
  lastError: string;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  destinations?: CampaignDestination[];
};

export type CampaignDestination = {
  id: string;
  type: 'recipient' | 'group' | 'status';
  label: string;
  status: DestinationStatus;
  attempts: number;
  error: string;
  sentAt: string | null;
  deliveredAt: string | null;
};

export type Recipient = {
  id: string;
  name: string;
  phone: string;
  whatsappId: string | null;
  category: string;
  consentStatus: ConsentStatus;
  source?: string;
  subscribedAt?: string | null;
  lastSentAt?: string | null;
  lastInteractionAt: string | null;
  createdAt: string;
};

export type RecipientPagination = {
  page: number;
  pageSize: number;
  total: number;
  pages: number;
};

export type RecipientCounts = {
  total: number;
  subscribed: number;
  pending: number;
  unsubscribed: number;
};

export type OperatorConnection = WhatsAppConnection & {
  qrUrl: string | null;
  pairingCode: string | null;
  pairingPhone: string | null;
  pairingExpiresAt: string | null;
  registered: boolean;
};

export type WhatsAppGroup = {
  id: string;
  name: string;
  inviteUrl: string;
  whatsappGroupId: string | null;
  status: GroupStatus;
  isApproved: boolean;
  allowsPromotions: boolean;
  memberCount: number | null;
  joinedAt: string | null;
  createdAt: string;
};

export type WhatsAppConnection = {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected' | 'error' | 'unavailable';
  phoneNumber: string;
  qrDataUrl: string | null;
  lastConnectedAt: string | null;
  lastError: string;
  configured: boolean;
};

export type DashboardStats = {
  totalAds: number;
  publishedAds: number;
  activeCampaigns: number;
  completedCampaigns: number;
  totalAttempts: number;
  successfulSends: number;
  failedSends: number;
  activity: { day: string; attempts: number; successful: number }[];
  recentCampaigns: Campaign[];
  connection: WhatsAppConnection;
};

export type UserPreferences = {
  viewMilestones: boolean;
  newReviews: boolean;
  lowBalance: boolean;
  weeklySummary: boolean;
  autoPause: boolean;
};
