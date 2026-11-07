import 'server-only';

import { isoNow, one, run } from '@/lib/db/client';
import { normalizeAudiencePhone } from '@/lib/db/audience';
import { DISCOVERY_CATEGORIES } from '@/lib/constants';

export type ConversationState = 'idle' | 'menu' | 'interests' | 'search' | 'discovering';

export type Conversation = {
  phone: string;
  state: ConversationState;
  interests: string[];
  lastFallbackAt: string | null;
  lastMenuAt: string | null;
  updatedAt: string;
};

type ConversationRow = {
  phone: string;
  state: ConversationState;
  interests: string;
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

function serialize(row: ConversationRow): Conversation {
  return {
    phone: row.phone,
    state: STATES.has(row.state) ? row.state : 'idle',
    interests: parseInterests(row.interests),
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
  if (row) return serialize(row);

  const now = isoNow();
  await run(
    `INSERT OR IGNORE INTO whatsapp_conversations
      (phone, state, interests, created_at, updated_at)
     VALUES (?, 'idle', '[]', ?, ?)`,
    [normalized, now, now],
  );
  return {
    phone: normalized,
    state: 'idle',
    interests: [],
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
    markFallback?: boolean;
    markMenu?: boolean;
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

  await run(
    `UPDATE whatsapp_conversations
        SET state = ?, interests = ?, last_fallback_at = ?, last_menu_at = ?, updated_at = ?
      WHERE phone = ?`,
    [
      state,
      JSON.stringify(interests),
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
    lastFallbackAt: input.markFallback ? now : current.lastFallbackAt,
    lastMenuAt: input.markMenu ? now : current.lastMenuAt,
    updatedAt: now,
  };
}
