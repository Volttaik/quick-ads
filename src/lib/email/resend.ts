import 'server-only';

import { Resend } from 'resend';
import { newId, run } from '@/lib/db/client';

type EmailInput = {
  userId?: string | null;
  to: string;
  type: string;
  subject: string;
  html: string;
  text?: string;
};

function configured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
}

async function record(input: EmailInput, status: 'sent' | 'failed' | 'skipped', providerId?: string, error?: string) {
  await run(
    `INSERT INTO email_notifications
      (id, user_id, type, recipient, subject, status, provider_id, error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId(), input.userId || null, input.type, input.to, input.subject, status, providerId || null, error || null, new Date().toISOString()],
  );
}

export async function sendEmail(input: EmailInput) {
  if (!configured()) {
    await record(input, 'skipped', undefined, 'Resend is not configured');
    if (process.env.NODE_ENV !== 'production') {
      console.info(`[quick-ads email:${input.type}] ${input.subject} -> ${input.to}`);
    }
    return { sent: false as const, reason: 'not_configured' as const };
  }

  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const result = await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL!,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
    });
    if (result.error) throw new Error(result.error.message);
    await record(input, 'sent', result.data?.id);
    return { sent: true as const, id: result.data?.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown Resend error';
    console.error('[quick-ads] email send failed', message);
    await record(input, 'failed', undefined, message);
    return { sent: false as const, reason: 'provider_error' as const };
  }
}

function shell(title: string, body: string, cta?: { label: string; href: string }) {
  return `<!doctype html>
<html><body style="margin:0;padding:32px;background:#fafafa;font-family:Arial,sans-serif;color:#18181b">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e4e4e7;border-radius:14px;padding:32px">
    <p style="margin:0 0 24px;font-size:18px;font-weight:700;color:#f2661b">quickads</p>
    <h1 style="font-size:24px;margin:0 0 14px">${title}</h1>
    <div style="font-size:15px;line-height:1.6;color:#52525b">${body}</div>
    ${cta ? `<p style="margin-top:24px"><a href="${cta.href}" style="display:inline-block;background:#f2661b;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600">${cta.label}</a></p>` : ''}
    <p style="margin-top:28px;font-size:12px;color:#a1a1aa">Quick Ads · Advertisement management and distribution.</p>
  </div>
</body></html>`;
}

export async function sendWelcomeEmail(user: { id: string; email: string; name: string }) {
  return sendEmail({
    userId: user.id,
    to: user.email,
    type: 'welcome',
    subject: 'Welcome to Quick Ads',
    html: shell(
      `Welcome, ${user.name.split(' ')[0]}`,
      'Your account is ready. Create an advertisement, upload its media, and choose approved recipients or groups to receive it.',
      { label: 'Open Quick Ads', href: `${process.env.APP_URL || 'http://localhost:3000'}/app` },
    ),
  });
}

export async function sendPasswordResetEmail(user: { id: string; email: string }, resetUrl: string) {
  return sendEmail({
    userId: user.id,
    to: user.email,
    type: 'password_reset',
    subject: 'Reset your Quick Ads password',
    html: shell(
      'Reset your password',
      'This link expires in one hour. If you did not request a reset, you can ignore this email.',
      { label: 'Reset password', href: resetUrl },
    ),
    text: `Reset your Quick Ads password: ${resetUrl}`,
  });
}

export async function sendCampaignEmail(userId: string, email: string, campaignId: string, status: string) {
  return sendEmail({
    userId,
    to: email,
    type: `campaign_${status}`,
    subject: `Campaign ${campaignId.slice(0, 8)} is ${status}`,
    html: shell(
      `Campaign ${status}`,
      `Your distribution campaign has been marked ${status} by the Ad Service. Open the dashboard for destination-level results.`,
      { label: 'View campaign', href: `${process.env.APP_URL || 'http://localhost:3000'}/app/ad-service` },
    ),
  });
}
