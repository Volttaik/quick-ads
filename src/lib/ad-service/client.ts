import 'server-only';

import QRCode from 'qrcode';
import { ApiError } from '@/lib/api';
import { isoNow, run } from '@/lib/db/client';
import { signedServiceRequest } from '@/lib/security/hmac';
import type { OperatorConnection, WhatsAppConnection } from '@/lib/types';

type ServiceConnection = {
  status: WhatsAppConnection['status'];
  phoneNumber?: string;
  qr?: string | null;
  pairingCode?: string | null;
  pairingPhone?: string | null;
  pairingExpiresAt?: string | null;
  registered?: boolean;
  lastConnectedAt?: string | null;
  lastError?: string;
};

export type { OperatorConnection };

export function serviceIsConfigured() {
  return Boolean(process.env.WHATSAPP_SERVICE_URL && process.env.WHATSAPP_SERVICE_SECRET);
}

async function readService(): Promise<ServiceConnection> {
  const response = await signedServiceRequest('/connection');
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Ad Service returned ${response.status}`);
  }
  return (await response.json()) as ServiceConnection;
}

async function persistSnapshot(data: ServiceConnection) {
  await run(
    `INSERT INTO whatsapp_connections (instance, status, phone_number, last_connected_at, last_error, updated_at)
     VALUES ('default', ?, ?, ?, ?, ?)
     ON CONFLICT(instance) DO UPDATE SET
       status = excluded.status, phone_number = excluded.phone_number,
       last_connected_at = COALESCE(excluded.last_connected_at, whatsapp_connections.last_connected_at),
       last_error = excluded.last_error, updated_at = excluded.updated_at`,
    [data.status, data.phoneNumber || '', data.lastConnectedAt || null, data.lastError || '', isoNow()],
  );
}

async function persistError(message: string) {
  await run(
    `INSERT INTO whatsapp_connections (instance, status, last_error, updated_at)
     VALUES ('default', 'error', ?, ?)
     ON CONFLICT(instance) DO UPDATE SET status = 'error', last_error = excluded.last_error, updated_at = excluded.updated_at`,
    [message, isoNow()],
  );
}

function unavailable(): WhatsAppConnection {
  return {
    status: 'unavailable',
    phoneNumber: '',
    qrDataUrl: null,
    lastConnectedAt: null,
    lastError: 'The Ad Service URL or service secret is not configured.',
    configured: false,
  };
}

/**
 * Customer-visible status only: no QR, pairing code or other authentication
 * material is ever returned to the advertiser dashboard.
 */
export async function getConnectionStatus(): Promise<WhatsAppConnection> {
  if (!serviceIsConfigured()) return unavailable();
  try {
    const data = await readService();
    await persistSnapshot(data);
    return {
      status: data.status,
      phoneNumber: data.phoneNumber || '',
      qrDataUrl: null,
      lastConnectedAt: data.lastConnectedAt || null,
      lastError: data.lastError || '',
      configured: true,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Ad Service is unreachable.';
    await persistError(message);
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

/** Operator-only snapshot, including the QR and pairing code. */
export async function getOperatorConnection(): Promise<OperatorConnection> {
  if (!serviceIsConfigured()) {
    return { ...unavailable(), qrUrl: null, pairingCode: null, pairingPhone: null, pairingExpiresAt: null, registered: false };
  }
  try {
    const data = await readService();
    await persistSnapshot(data);
    const qrUrl = data.qr ? await QRCode.toDataURL(data.qr, { margin: 1, width: 320 }) : null;
    return {
      status: data.status,
      phoneNumber: data.phoneNumber || '',
      qrDataUrl: qrUrl,
      qrUrl,
      pairingCode: data.pairingCode || null,
      pairingPhone: data.pairingPhone || null,
      pairingExpiresAt: data.pairingExpiresAt || null,
      registered: Boolean(data.registered),
      lastConnectedAt: data.lastConnectedAt || null,
      lastError: data.lastError || '',
      configured: true,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Ad Service is unreachable.';
    await persistError(message);
    return {
      status: 'error',
      phoneNumber: '',
      qrDataUrl: null,
      qrUrl: null,
      pairingCode: null,
      pairingPhone: null,
      pairingExpiresAt: null,
      registered: false,
      lastConnectedAt: null,
      lastError: message,
      configured: true,
    };
  }
}

export async function requestServicePairingCode(phoneNumber: string): Promise<OperatorConnection> {
  const response = await signedServiceRequest('/connection/pairing-code', {
    method: 'POST',
    body: { phoneNumber },
  });
  await requireServiceResponse(response, 'The Ad Service could not create a pairing code.');
  return getOperatorConnection();
}

export async function restartServiceConnection(clearSession = false): Promise<OperatorConnection> {
  const response = await signedServiceRequest('/connection/restart', {
    method: 'POST',
    body: { clearSession },
  });
  await requireServiceResponse(response, 'The Ad Service could not restart the WhatsApp connection.');
  return getOperatorConnection();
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
