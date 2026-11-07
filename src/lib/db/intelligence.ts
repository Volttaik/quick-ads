import 'server-only';

import { all, one } from '@/lib/db/client';

const SUCCESS = "('sent', 'delivered', 'read')";

type AudienceCountsRow = {
  total: number;
  subscribed: number;
  unsubscribed: number;
  approved: number;
  approval_pending: number;
  active_7d: number;
  new_7d: number;
  stopped: number;
};

type DeliveryCountsRow = {
  individual_sent: number;
  group_sent: number;
  delivered: number;
  read_count: number;
  failed: number;
  individual_today: number;
  individual_week: number;
};

type GroupCountsRow = {
  total: number;
  active: number;
  group_posts: number;
  last_posted_at: string | null;
};

type ConversationCountsRow = {
  total: number;
  active_7d: number;
};

function count(value: unknown) {
  return Number(value) || 0;
}

/**
 * Read-only owner metrics. Private JIDs are returned only through the
 * HMAC-protected internal API and rendered only in the password-protected
 * owner console, never in a customer campaign report.
 */
export async function getRecipientIntelligence() {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const todayIso = today.toISOString();

  const [audience, deliveries, groups, conversations, stateRows, interestRows, recentRecipients, recentGroupPosts] =
    await Promise.all([
      one<AudienceCountsRow>(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN consent_status = 'subscribed' THEN 1 ELSE 0 END), 0) AS subscribed,
                COALESCE(SUM(CASE WHEN consent_status = 'unsubscribed' THEN 1 ELSE 0 END), 0) AS unsubscribed,
                COALESCE(SUM(CASE WHEN approval_status = 'approved' THEN 1 ELSE 0 END), 0) AS approved,
                COALESCE(SUM(CASE WHEN approval_status = 'pending' THEN 1 ELSE 0 END), 0) AS approval_pending,
                COALESCE(SUM(CASE WHEN last_interaction_at >= ? THEN 1 ELSE 0 END), 0) AS active_7d,
                COALESCE(SUM(CASE WHEN COALESCE(first_interacted_at, created_at) >= ? THEN 1 ELSE 0 END), 0) AS new_7d,
                COALESCE(SUM(CASE WHEN subscription_status = 'stopped' THEN 1 ELSE 0 END), 0) AS stopped
           FROM whatsapp_audience`,
        [weekAgo, weekAgo],
      ),
      one<DeliveryCountsRow>(
        `SELECT
           COALESCE(SUM(CASE WHEN destination_type = 'recipient' AND status IN ${SUCCESS} THEN 1 ELSE 0 END), 0) AS individual_sent,
           COALESCE(SUM(CASE WHEN destination_type = 'group' AND status IN ${SUCCESS} THEN 1 ELSE 0 END), 0) AS group_sent,
           COALESCE(SUM(CASE WHEN destination_type = 'recipient' AND delivered_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS delivered,
           COALESCE(SUM(CASE WHEN destination_type = 'recipient' AND read_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS read_count,
           COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
           COALESCE(SUM(CASE WHEN destination_type = 'recipient' AND sent_at >= ? THEN 1 ELSE 0 END), 0) AS individual_today,
           COALESCE(SUM(CASE WHEN destination_type = 'recipient' AND sent_at >= ? THEN 1 ELSE 0 END), 0) AS individual_week
         FROM advertisement_distributions`,
        [todayIso, weekAgo],
      ),
      one<GroupCountsRow>(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN status = 'joined' AND authorized = 1 AND approval_status = 'approved' THEN 1 ELSE 0 END), 0) AS active,
                (SELECT COUNT(*) FROM advertisement_distributions
                  WHERE destination_type = 'group' AND status IN ${SUCCESS}) AS group_posts,
                (SELECT MAX(sent_at) FROM advertisement_distributions
                  WHERE destination_type = 'group' AND status IN ${SUCCESS}) AS last_posted_at
           FROM whatsapp_broadcast_groups`,
      ),
      one<ConversationCountsRow>(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN updated_at >= ? THEN 1 ELSE 0 END), 0) AS active_7d
           FROM whatsapp_conversations`,
        [weekAgo],
      ),
      all<{ state: string; total: number }>(
        'SELECT state, COUNT(*) AS total FROM whatsapp_conversations GROUP BY state',
      ),
      all<{ interests: string }>('SELECT interests FROM whatsapp_conversations'),
      all<{
        id: string;
        phone: string;
        display_name: string;
        consent_status: string;
        approval_status: string;
        subscription_status: string;
        last_interaction_at: string | null;
        last_advertisement_id: string | null;
        total_ads: number;
        interests: string | null;
      }>(
        `SELECT w.id, w.phone, w.display_name, w.consent_status, w.approval_status,
                w.subscription_status, w.last_interaction_at, w.last_advertisement_id,
                (SELECT COUNT(*) FROM advertisement_distributions d
                  WHERE d.destination_type = 'recipient'
                    AND (d.recipient_id = w.id OR (d.recipient_id IS NULL AND d.destination_address = w.phone))
                    AND d.status IN ${SUCCESS}) AS total_ads,
                (SELECT c.interests FROM whatsapp_conversations c WHERE c.phone = w.phone LIMIT 1) AS interests
           FROM whatsapp_audience w
          ORDER BY COALESCE(w.last_interaction_at, w.created_at) DESC
          LIMIT 10`,
      ),
      all<{
        destination_address: string;
        sent_at: string;
        title: string;
        name: string | null;
      }>(
        `SELECT d.destination_address, d.sent_at, a.title, g.name
           FROM advertisement_distributions d
           JOIN advertisements a ON a.id = d.advertisement_id
           LEFT JOIN whatsapp_broadcast_groups g ON g.whatsapp_group_id = d.destination_address
          WHERE d.destination_type = 'group' AND d.status IN ${SUCCESS}
          ORDER BY d.sent_at DESC
          LIMIT 8`,
      ),
    ]);

  const interestCounts = new Map<string, number>();
  for (const row of interestRows) {
    try {
      const parsed = JSON.parse(row.interests || '[]') as unknown;
      if (!Array.isArray(parsed)) continue;
      for (const value of new Set(parsed.map((item) => String(item)))) {
        interestCounts.set(value, (interestCounts.get(value) || 0) + 1);
      }
    } catch {
      // A malformed preference row is ignored rather than breaking the panel.
    }
  }

  return {
    counts: {
      totalRecipients: count(audience?.total),
      subscribed: count(audience?.subscribed),
      unsubscribed: count(audience?.unsubscribed),
      approved: count(audience?.approved),
      approvalPending: count(audience?.approval_pending),
      active7d: count(audience?.active_7d),
      new7d: count(audience?.new_7d),
      stopped: count(audience?.stopped),
    },
    deliveries: {
      individualSent: count(deliveries?.individual_sent),
      individualToday: count(deliveries?.individual_today),
      individualWeek: count(deliveries?.individual_week),
      delivered: count(deliveries?.delivered),
      read: count(deliveries?.read_count),
      failed: count(deliveries?.failed),
    },
    groups: {
      total: count(groups?.total),
      active: count(groups?.active),
      posts: count(groups?.group_posts),
      lastPostedAt: groups?.last_posted_at || null,
    },
    conversations: {
      total: count(conversations?.total),
      active7d: count(conversations?.active_7d),
      byState: Object.fromEntries(stateRows.map((row) => [row.state, count(row.total)])),
    },
    interests: [...interestCounts.entries()]
      .map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
      .slice(0, 12),
    recentRecipients: recentRecipients.map((row) => {
      let interests: string[] = [];
      try {
        const parsed = JSON.parse(row.interests || '[]') as unknown;
        if (Array.isArray(parsed)) interests = parsed.map((item) => String(item)).slice(0, 9);
      } catch {
        interests = [];
      }
      return {
        id: row.id,
        phone: row.phone,
        displayName: row.display_name || '',
        consentStatus: row.consent_status,
        approvalStatus: row.approval_status,
        subscriptionStatus: row.subscription_status,
        lastInteractionAt: row.last_interaction_at,
        lastAdvertisementId: row.last_advertisement_id || '',
        totalAds: count(row.total_ads),
        interests,
      };
    }),
    recentGroupPosts: recentGroupPosts.map((row) => ({
      groupJid: row.destination_address,
      groupName: row.name || row.destination_address,
      title: row.title,
      at: row.sent_at,
    })),
    generatedAt: now.toISOString(),
  };
}
