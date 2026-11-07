import 'server-only';

import { isoNow, one, run } from '@/lib/db/client';
import { normalizeAudiencePhone } from '@/lib/db/audience';
import { DISCOVERY_CATEGORIES } from '@/lib/constants';

export type ConversationState = 'idle' | 'menu' | 'interests' | 'search' | 'discovering';

export type PresentedAdvertisement = {
  id: string;
  title: string;
  category: string;
  contactPhone: string;
  websiteUrl: string;
  presentedAt: string;
};

export type Conversation = {
  phone: string;
  recipientId: string | null;
  state: ConversationState;
  interests: string[];
  lastIntent: string;
  lastSearch: string;
  lastCategories: string[];
  presentedAds: PresentedAdvertisement[];
  aboutSentAt: string | null;
  advertiseSentAt: string | null;
  lastGreetingAt: string | null;
  lastFallbackAt: string | null;
  lastMenuAt: string | null;
  updatedAt: string;
};

type ConversationRow = {
  phone: string;
  recipient_id: string | null;
  state: ConversationState;
  interests: string;
  last_intent: string;
  last_search: string;
  last_categories: string;
  presented_ads: string;
  about_sent_at: string | null;
  advertise_sent_at: string | null;
  last_greeting_at: string | null;
  last_fallback_at: string | null;
  last_menu_at: string | null;
  updated_at: string;
};

const STATES = new Set<ConversationState>(['idle', 'menu', 'interests', 'search', 'discovering']);

function parseInterests(raw: string) {
  try {
    const parsed = JSON.parse(raw || '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((value) => String(value))
      .filter((value) => (DISCOVERY_CATEGORIES as readonly string[]).includes(value))
      .slice(0, DISCOVERY_CATEGORIES.length);
  } catch {
    return [];
  }
}

function parsePresented(raw: string): PresentedAdvertisement[] {
  try {
    const parsed = JSON.parse(raw || '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((value) => {
        if (!value || typeof value !== 'object') return null;
        const item = value as Record<string, unknown>;
        const id = String(item.id || '').slice(0, 80);
        if (!id) return null;
        return {
          id,
          title: String(item.title || '').slice(0, 200),
          category: String(item.category || '').slice(0, 80),
          contactPhone: String(item.contactPhone || '').slice(0, 30),
          websiteUrl: String(item.websiteUrl || '').slice(0, 300),
          presentedAt: String(item.presentedAt || '').slice(0, 40),
        };
      })
      .filter((value): value is PresentedAdvertisement => Boolean(value))
      .slice(-20);
  } catch {
    return [];
  }
}

function serialize(row: ConversationRow): Conversation {
  return {
    phone: row.phone,
    recipientId: row.recipient_id,
    state: STATES.has(row.state) ? row.state : 'idle',
    interests: parseInterests(row.interests),
    lastIntent: row.last_intent || '',
    lastSearch: row.last_search || '',
    lastCategories: parseInterests(row.last_categories),
    presentedAds: parsePresented(row.presented_ads),
    aboutSentAt: row.about_sent_at,
    advertiseSentAt: row.advertise_sent_at,
    lastGreetingAt: row.last_greeting_at,
    lastFallbackAt: row.last_fallback_at,
    lastMenuAt: row.last_menu_at,
    updatedAt: row.updated_at,
  };
}

export async function getConversation(phone: string): Promise<Conversation> {
  const normalized = normalizeAudiencePhone(phone);
  const row = await one<ConversationRow>('SELECT * FROM whatsapp_conversations WHERE phone = ?', [
    normalized,
  ]);
  if (row) {
    if (!row.recipient_id) {
      const audience = await one<{ id: string }>('SELECT id FROM whatsapp_audience WHERE phone = ?', [
        normalized,
      ]);
      if (audience) {
        await run(
          'UPDATE whatsapp_conversations SET recipient_id = ?, updated_at = ? WHERE phone = ?',
          [audience.id, isoNow(), normalized],
        );
        row.recipient_id = audience.id;
      }
    }
    return serialize(row);
  }

  const now = isoNow();
  const audience = await one<{ id: string }>('SELECT id FROM whatsapp_audience WHERE phone = ?', [
    normalized,
  ]);
  await run(
    `INSERT OR IGNORE INTO whatsapp_conversations
      (phone, recipient_id, state, interests, created_at, updated_at)
     VALUES (?, ?, 'idle', '[]', ?, ?)`,
    [normalized, audience?.id || null, now, now],
  );
  const inserted = await one<ConversationRow>('SELECT * FROM whatsapp_conversations WHERE phone = ?', [
    normalized,
  ]);
  if (inserted) return serialize(inserted);
  return {
    phone: normalized,
    recipientId: audience?.id || null,
    state: 'idle',
    interests: [],
    lastIntent: '',
    lastSearch: '',
    lastCategories: [],
    presentedAds: [],
    aboutSentAt: null,
    advertiseSentAt: null,
    lastGreetingAt: null,
    lastFallbackAt: null,
    lastMenuAt: null,
    updatedAt: now,
  };
}

export async function updateConversation(
  phone: string,
  input: {
    state?: ConversationState;
    interests?: string[];
    lastIntent?: string;
    lastSearch?: string;
    lastCategories?: string[];
    presentedAds?: PresentedAdvertisement[];
    markFallback?: boolean;
    markMenu?: boolean;
    markAbout?: boolean;
    markAdvertise?: boolean;
    markGreeting?: boolean;
  },
): Promise<Conversation> {
  const current = await getConversation(phone);
  const now = isoNow();
  const state = input.state && STATES.has(input.state) ? input.state : current.state;
  const interests = input.interests
    ? [...new Set(input.interests)]
        .filter((value) => (DISCOVERY_CATEGORIES as readonly string[]).includes(value))
        .slice(0, DISCOVERY_CATEGORIES.length)
    : current.interests;
  const lastCategories = input.lastCategories
    ? [...new Set(input.lastCategories)]
        .filter((value) => (DISCOVERY_CATEGORIES as readonly string[]).includes(value))
        .slice(0, DISCOVERY_CATEGORIES.length)
    : current.lastCategories;
  const presentedAds = (input.presentedAds || current.presentedAds)
    .filter((ad) => Boolean(ad.id))
    .slice(-20);

  await run(
    `UPDATE whatsapp_conversations
        SET recipient_id = ?, state = ?, interests = ?, last_intent = ?, last_search = ?,
            last_categories = ?, presented_ads = ?, about_sent_at = ?, advertise_sent_at = ?,
            last_greeting_at = ?, last_fallback_at = ?, last_menu_at = ?, updated_at = ?
      WHERE phone = ?`,
    [
      current.recipientId,
      state,
      JSON.stringify(interests),
      String(input.lastIntent ?? current.lastIntent).slice(0, 80),
      String(input.lastSearch ?? current.lastSearch).slice(0, 80),
      JSON.stringify(lastCategories),
      JSON.stringify(presentedAds),
      input.markAbout ? now : current.aboutSentAt,
      input.markAdvertise ? now : current.advertiseSentAt,
      input.markGreeting ? now : current.lastGreetingAt,
      input.markFallback ? now : current.lastFallbackAt,
      input.markMenu ? now : current.lastMenuAt,
      now,
      current.phone,
    ],
  );

  return {
    ...current,
    state,
    interests,
    lastIntent: String(input.lastIntent ?? current.lastIntent).slice(0, 80),
    lastSearch: String(input.lastSearch ?? current.lastSearch).slice(0, 80),
    lastCategories,
    presentedAds,
    aboutSentAt: input.markAbout ? now : current.aboutSentAt,
    advertiseSentAt: input.markAdvertise ? now : current.advertiseSentAt,
    lastGreetingAt: input.markGreeting ? now : current.lastGreetingAt,
    lastFallbackAt: input.markFallback ? now : current.lastFallbackAt,
    lastMenuAt: input.markMenu ? now : current.lastMenuAt,
    updatedAt: now,
  };
}
