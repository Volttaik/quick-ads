import 'server-only';

import { isoNow, newId, one, run } from '@/lib/db/client';
import { createNotification } from '@/lib/db/notifications';
import { normalizePhone } from '@/lib/sms/phone';
import { getSmsProvider, SmsProviderError } from '@/lib/sms/provider';
import { prepareSmsText } from '@/lib/sms/segments';

/**
 * The advertiser's complimentary first message.
 *
 * One row per campaign, enforced by a UNIQUE submission_id: every dispatcher
 * run inserts with INSERT OR IGNORE, so a retry (or two overlapping runs) can
 * never send the advertiser a second copy.
 *
 * The row lives outside sms_messages on purpose. Recipient counts, unique
 * reach, page totals and the campaign budget all read sms_messages, and the
 * preview must not consume any of the purchased quantity.
 */

export type AdvertiserPreviewStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';

export type AdvertiserPreviewRow = {
  id: string;
  submission_id: string;
  advertisement_id: string;
  user_id: string;
  phone: string;
  status: AdvertiserPreviewStatus;
  attempts: number;
  provider_message_id: string | null;
  provider_status: string;
  pages: number;
  cost_kobo: number;
  error: string;
  next_attempt_at: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Tries before the preview is abandoned and the campaign is allowed through. */
const MAX_ATTEMPTS = 3;
/** Wait before retrying a preview the provider rejected temporarily. */
const RETRY_MINUTES = 20;
/** A crash can leave a row mid-send; it is never resent automatically. */
const STALE_MINUTES = 10;

/**
 * Returns the campaign's preview row, creating it on first use. A number that
 * cannot receive a message marks the preview as skipped instead of sending to
 * an unverified or malformed number.
 */
export async function ensureAdvertiserPreview(input: {
  submissionId: string;
  advertisementId: string;
  userId: string;
}): Promise<AdvertiserPreviewRow> {
  const existing = await one<AdvertiserPreviewRow>(
    'SELECT * FROM advertiser_preview_messages WHERE submission_id = ?',
    [input.submissionId],
  );
  if (existing) return existing;

  const owner = await one<{ phone: string; whatsapp: string }>(
    'SELECT phone, whatsapp FROM users WHERE id = ?',
    [input.userId],
  );
  // The number confirmed on the account is the only one used here.
  const phone = normalizePhone(owner?.phone || owner?.whatsapp || '');
  const now = isoNow();
  const inserted = await run(
    `INSERT OR IGNORE INTO advertiser_preview_messages
       (id, submission_id, advertisement_id, user_id, phone, status, attempts,
        pages, cost_kobo, error, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, 1, 0, '', ?, ?)`,
    [
      newId(),
      input.submissionId,
      input.advertisementId,
      input.userId,
      phone || '',
      phone ? 'pending' : 'skipped',
      now,
      now,
    ],
  );

  if (!phone && Number(inserted.rowsAffected) > 0) {
    await createNotification(input.userId, {
      title: 'Add a phone number for your first message',
      body: 'Your campaign is running, but we could not send your complimentary first message because the number on your account is not a valid Nigerian mobile number. Update it in your profile.',
      kind: 'system',
    }).catch(() => undefined);
  }

  const row = await one<AdvertiserPreviewRow>(
    'SELECT * FROM advertiser_preview_messages WHERE submission_id = ?',
    [input.submissionId],
  );
  if (!row) throw new Error('The advertiser preview message could not be recorded.');
  return row;
}

/** Frees previews left mid-send by a crash, without ever sending twice. */
export async function recoverStaleAdvertiserPreviews() {
  const cutoff = new Date(Date.now() - STALE_MINUTES * 60_000).toISOString();
  await run(
    `UPDATE advertiser_preview_messages
        SET status = 'failed',
            error = 'The provider outcome was unknown after a restart; the preview was not resent to avoid a duplicate.',
            next_attempt_at = NULL,
            updated_at = ?
      WHERE status = 'sending' AND updated_at < ?`,
    [isoNow(), cutoff],
  );
}

/**
 * Sends the preview when it is due and reports whether the audience batch may
 * start. `false` means "hold this campaign and try again on a later run".
 */
export async function advanceAdvertiserPreview(input: {
  preview: AdvertiserPreviewRow;
  /** Exactly the text the audience receives. */
  body: string;
  senderId: string;
  callbackUrl: string;
}): Promise<boolean> {
  const { preview } = input;
  if (['sent', 'skipped', 'failed'].includes(preview.status)) return true;
  // Another run claimed it and will finish (or the lease recovers later).
  if (preview.status === 'sending') return false;
  if (preview.next_attempt_at && Date.parse(preview.next_attempt_at) > Date.now()) return false;

  const now = isoNow();
  const claim = await run(
    `UPDATE advertiser_preview_messages
        SET status = 'sending', attempts = attempts + 1, updated_at = ?
      WHERE id = ? AND status = 'pending' AND attempts < ?`,
    [now, preview.id, MAX_ATTEMPTS],
  );
  if (Number(claim.rowsAffected) !== 1) return false;

  const prepared = prepareSmsText(input.body);
  try {
    const result = await getSmsProvider().send({
      to: preview.phone,
      body: prepared.text,
      senderId: input.senderId,
      reference: `qa_preview_${preview.submission_id.replace(/-/g, '').slice(0, 12)}`,
      unicode: prepared.segments.unicode,
      callbackUrl: input.callbackUrl,
    });
    await run(
      `UPDATE advertiser_preview_messages
          SET status = 'sent', provider_message_id = ?, provider_status = 'submitted',
              pages = ?, cost_kobo = ?, error = '', sent_at = ?, next_attempt_at = NULL, updated_at = ?
        WHERE id = ?`,
      [result.messageId, result.pages, result.costKobo, now, now, preview.id],
    );
    return true;
  } catch (error) {
    const providerError = error instanceof SmsProviderError ? error : null;
    const detail = `${providerError?.code || ''} ${providerError?.message || ''}`;
    const message = String(
      providerError?.message || (error instanceof Error ? error.message : 'The preview message could not be sent.'),
    ).slice(0, 500);

    // The provider already carried this exact message to this number.
    if (providerError?.code === 'BSNG-2012' || providerError?.httpStatus === 409) {
      await run(
        `UPDATE advertiser_preview_messages
            SET status = 'sent', provider_status = 'duplicate', error = ?, sent_at = ?, updated_at = ?
          WHERE id = ?`,
        [message, now, now, preview.id],
      );
      return true;
    }

    // An empty wallet is temporary: keep the preview pending and let the next
    // run try again instead of burning its attempts.
    if (/insufficient|balance|wallet|credit/i.test(detail)) {
      await run(
        `UPDATE advertiser_preview_messages
            SET status = 'pending', attempts = MAX(attempts - 1, 0), error = ?, next_attempt_at = ?, updated_at = ?
          WHERE id = ?`,
        [
          'The delivery account balance is too low to send the preview right now; it will be retried.',
          new Date(Date.now() + 60 * 60_000).toISOString(),
          now,
          preview.id,
        ],
      );
      return false;
    }

    const attempts = Number(preview.attempts) + 1;
    const retry = Boolean(providerError?.retryable) && attempts < MAX_ATTEMPTS;
    await run(
      `UPDATE advertiser_preview_messages
          SET status = ?, error = ?, next_attempt_at = ?, updated_at = ?
        WHERE id = ?`,
      [retry ? 'pending' : 'failed', message, retry ? new Date(Date.now() + RETRY_MINUTES * 60_000).toISOString() : null, now, preview.id],
    );

    if (!retry) {
      // Never pretend it worked: the advertiser is told, and the paid campaign
      // is not blocked forever by a preview that will not go through.
      await createNotification(preview.user_id, {
        title: 'Your first message could not be sent',
        body: 'The complimentary copy of your advertisement did not reach your phone. Your campaign is still running — check the number in your profile and contact support if it keeps failing.',
        kind: 'system',
      }).catch(() => undefined);
    }
    return false;
  }
}
