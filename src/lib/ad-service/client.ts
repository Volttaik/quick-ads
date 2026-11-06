import 'server-only';

import QRCode from 'qrcode';
import { ApiError } from '@/lib/api';
import { isoNow, run } from '@/lib/db/client';
import { signedServiceRequest } from '@/lib/security/hmac';
import type { WhatsAppConnection } from '@/lib/types';

type ServiceConnection = {
  status: WhatsAppConnection['status'];
  phoneNumber?: string;
  qr?: string | null;
  lastConnectedAt?: string | null;
  lastError?: string;
};

export function serviceIsConfigured() {
  return Boolean(process.env.WHATSAPP_SERVICE_URL && process.env.WHATSAPP_SERVICE_SECRET);
}

export async function getConnectionStatus(): Promise<WhatsAppConnection> {
  if (!serviceIsConfigured()) {
    return {
      status: 'unavailable',
      phoneNumber: '',
      qrDataUrl: null,
      lastConnectedAt: null,
      lastError: 'The Ad Service URL or service secret is not configured.',
      configured: false,
    };
  }

  try {
    const response = await signedServiceRequest('/connection');
    if (!response.ok) {
      const body = await response.text();
      throw new Error(body || `Ad Service returned ${response.status}`);
    }
    const data = (await response.json()) as ServiceConnection;
    const qrDataUrl = data.qr ? await QRCode.toDataURL(data.qr, { margin: 1, width: 320 }) : null;
    await run(
      `INSERT INTO whatsapp_connections (instance, status, phone_number, last_connected_at, last_error, updated_at)
       VALUES ('default', ?, ?, ?, ?, ?)
       ON CONFLICT(instance) DO UPDATE SET
         status = excluded.status, phone_number = excluded.phone_number,
         last_connected_at = COALESCE(excluded.last_connected_at, whatsapp_connections.last_connected_at),
         last_error = excluded.last_error, updated_at = excluded.updated_at`,
      [data.status, data.phoneNumber || '', data.lastConnectedAt || null, data.lastError || '', isoNow()],
    );
    return {
      status: data.status,
      phoneNumber: data.phoneNumber || '',
      qrDataUrl,
      lastConnectedAt: data.lastConnectedAt || null,
      lastError: data.lastError || '',
      configured: true,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Ad Service is unreachable.';
    await run(
      `INSERT INTO whatsapp_connections (instance, status, last_error, updated_at)
       VALUES ('default', 'error', ?, ?)
       ON CONFLICT(instance) DO UPDATE SET status = 'error', last_error = excluded.last_error, updated_at = excluded.updated_at`,
      [message, isoNow()],
    );
    return {
      status: 'error',
      phoneNumber: '',
      qrDataUrl: null,
      lastConnectedAt: null,
      lastError: message,
      configured: true,
    };
  }
}

async function requireServiceResponse(response: Response, fallback: string) {
  if (!response.ok) {
    let message = fallback;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // The service does not have to return JSON on a transport error.
    }
    throw new ApiError(response.status >= 500 ? 502 : response.status, message);
  }
  return response;
}

export async function startServiceCampaign(campaignId: string) {
  const response = await signedServiceRequest('/campaigns/start', {
    method: 'POST',
    body: { campaignId },
  });
  return requireServiceResponse(response, 'The Ad Service could not start this campaign.');
}

export async function controlServiceCampaign(campaignId: string, action: 'pause' | 'resume' | 'cancel') {
  const response = await signedServiceRequest(`/campaigns/${campaignId}/${action}`, {
    method: 'POST',
    body: { campaignId },
  });
  return requireServiceResponse(response, `The Ad Service could not ${action} this campaign.`);
}

export async function joinServiceGroup(inviteUrl: string) {
  const response = await signedServiceRequest('/groups/join', {
    method: 'POST',
    body: { inviteUrl },
  });
  await requireServiceResponse(response, 'The Ad Service could not join that group.');
  return (await response.json()) as {
    whatsappGroupId: string;
    name?: string;
    memberCount?: number;
    status: 'joined' | 'restricted' | 'invalid';
  };
}
