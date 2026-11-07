import 'server-only';

import { isoNow, one, run } from '@/lib/db/client';
import { normalizeAudiencePhone } from '@/lib/db/audience';
import {
  applyParticipantIntroReceipt,
  markParticipantIntro,
} from '@/lib/db/participants';

export type IntroState = {
  introSent: boolean;
  introSentAt: string | null;
  introStatus: 'pending' | 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
  introMessageId: string | null;
};

type ContactRow = {
  phone: string;
  intro_sent_at: string | null;
  intro_message_id: string | null;
  intro_status: string;
  intro_delivered_at: string | null;
  intro_read_at: string | null;
};

/**
 * Whether an individual recipient has already received the Quick Ads
 * introduction. Consent-tracked recipients also count as introduced when the
 * website recorded a welcome message, so they are never introduced twice.
 */
export async function getIntroState(phone: string): Promise<IntroState> {
  const normalized = normalizeAudiencePhone(phone);
  if (!normalized) {
    return { introSent: false, introSentAt: null, introStatus: 'pending', introMessageId: null };
  }

  const [contact, audience] = await Promise.all([
    one<ContactRow>('SELECT * FROM whatsapp_contacts WHERE phone = ?', [normalized]),
    one<{ welcome_sent_at: string | null }>(
      'SELECT welcome_sent_at FROM whatsapp_audience WHERE phone = ?',
      [normalized],
    ),
  ]);
  const sentAt = contact?.intro_sent_at || audience?.welcome_sent_at || null;
  return {
    introSent: Boolean(sentAt),
    introSentAt: sentAt,
    introStatus: (contact?.intro_status || (sentAt ? 'sent' : 'pending')) as IntroState['introStatus'],
    introMessageId: contact?.intro_message_id || null,
  };
}

/**
 * Records the introduction after WhatsApp accepted it. This survives restarts
 * and is written before the advertisement is sent, so a failure between the
 * two messages retries only the advertisement — never the introduction.
 */
export async function markIntroSent(phone: string, messageId = ''): Promise<IntroState> {
  const normalized = normalizeAudiencePhone(phone);
  if (!normalized) {
    return { introSent: false, introSentAt: null, introStatus: 'pending', introMessageId: null };
  }

  const now = isoNow();
  await run(
    `INSERT INTO whatsapp_contacts
       (phone, intro_sent_at, intro_message_id, intro_status, created_at, updated_at)
     VALUES (?, ?, ?, 'sent', ?, ?)
     ON CONFLICT(phone) DO UPDATE SET
       intro_sent_at = COALESCE(whatsapp_contacts.intro_sent_at, excluded.intro_sent_at),
       intro_message_id = COALESCE(whatsapp_contacts.intro_message_id, excluded.intro_message_id),
       intro_status = CASE
         WHEN whatsapp_contacts.intro_status IN ('delivered', 'read') THEN whatsapp_contacts.intro_status
         ELSE 'sent'
       END,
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

  // Mirror the delivery state into the participant directory for the owner.
  await markParticipantIntro(normalized, messageId).catch(() => undefined);

  return getIntroState(normalized);
}

/**
 * Turns WhatsApp acknowledgements into persisted introduction delivery state.
 * Distribution receipts are handled separately; an intro message id that does
 * not belong to a campaign simply matches no distribution row.
 */
export async function applyIntroReceipts(
  receipts: Array<{ messageId: string; status: 'delivered' | 'read' }>,
) {
  const now = isoNow();
  let updated = 0;
  for (const receipt of receipts) {
    const contact = await one<ContactRow>('SELECT * FROM whatsapp_contacts WHERE intro_message_id = ?', [
      receipt.messageId,
    ]);
    if (!contact) continue;

    if (receipt.status === 'read') {
      await run(
        `UPDATE whatsapp_contacts
            SET intro_status = 'read',
                intro_delivered_at = COALESCE(intro_delivered_at, ?),
                intro_read_at = COALESCE(intro_read_at, ?),
                updated_at = ?
          WHERE intro_message_id = ?`,
        [now, now, now, receipt.messageId],
      );
    } else {
      await run(
        `UPDATE whatsapp_contacts
            SET intro_status = CASE WHEN intro_status = 'read' THEN 'read' ELSE 'delivered' END,
                intro_delivered_at = COALESCE(intro_delivered_at, ?),
                updated_at = ?
          WHERE intro_message_id = ?`,
        [now, now, receipt.messageId],
      );
    }

    await applyParticipantIntroReceipt(contact.phone, receipt.status, now).catch(() => undefined);
    updated += 1;
  }
  return { updated };
}
