import 'server-only';

import { isoNow, one, run } from '@/lib/db/client';
import { normalizeAudiencePhone } from '@/lib/db/audience';

export type IntroState = {
  introSent: boolean;
  introSentAt: string | null;
};

type ContactRow = {
  phone: string;
  intro_sent_at: string | null;
  intro_message_id: string | null;
};

/**
 * Whether an individual recipient has already received the Quick Ads
 * introduction. Consent-tracked recipients also count as introduced when the
 * website recorded a welcome message, so they are never introduced twice.
 */
export async function getIntroState(phone: string): Promise<IntroState> {
  const normalized = normalizeAudiencePhone(phone);
  if (!normalized) return { introSent: false, introSentAt: null };

  const [contact, audience] = await Promise.all([
    one<ContactRow>('SELECT * FROM whatsapp_contacts WHERE phone = ?', [normalized]),
    one<{ welcome_sent_at: string | null }>(
      'SELECT welcome_sent_at FROM whatsapp_audience WHERE phone = ?',
      [normalized],
    ),
  ]);
  const sentAt = contact?.intro_sent_at || audience?.welcome_sent_at || null;
  return { introSent: Boolean(sentAt), introSentAt: sentAt };
}

/**
 * Records the introduction after WhatsApp accepted it. This survives restarts
 * and is written before the advertisement is sent, so a failure between the
 * two messages retries only the advertisement — never the introduction.
 */
export async function markIntroSent(phone: string, messageId = ''): Promise<IntroState> {
  const normalized = normalizeAudiencePhone(phone);
  if (!normalized) return { introSent: false, introSentAt: null };

  const now = isoNow();
  await run(
    `INSERT INTO whatsapp_contacts (phone, intro_sent_at, intro_message_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(phone) DO UPDATE SET
       intro_sent_at = COALESCE(whatsapp_contacts.intro_sent_at, excluded.intro_sent_at),
       intro_message_id = COALESCE(excluded.intro_message_id, whatsapp_contacts.intro_message_id),
       updated_at = excluded.updated_at`,
    [normalized, now, messageId.slice(0, 200), now, now],
  );

  // Keep the consent record consistent for subscribers; the separate contact
  // row covers operator-allowlisted numbers that have no audience row.
  await run(
    `UPDATE whatsapp_audience SET welcome_sent_at = COALESCE(welcome_sent_at, ?), updated_at = ?
      WHERE phone = ?`,
    [now, now, normalized],
  ).catch(() => undefined);

  const state = await getIntroState(normalized);
  return state;
}
