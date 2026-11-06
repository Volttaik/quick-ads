'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Link2, QrCode, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import {
  Button, Chip, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader,
} from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';
import type { OperatorConnection, WhatsAppGroup } from '@/lib/types';

const statusColor: Record<OperatorConnection['status'], 'success' | 'warning' | 'primary' | 'default' | 'danger'> = {
  connected: 'success',
  qr: 'warning',
  connecting: 'primary',
  disconnected: 'default',
  error: 'danger',
  unavailable: 'default',
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { ...(init?.body ? { 'content-type': 'application/json' } : {}), ...init?.headers },
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string; fields?: Record<string, string> };
  if (!response.ok) throw new Error(data.fields ? Object.values(data.fields)[0] : data.error || 'Request failed.');
  return data;
}

export default function Operator() {
  const [connection, setConnection] = useState<OperatorConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [phone, setPhone] = useState('');
  const [command, setCommand] = useState('/join ');
  const [result, setResult] = useState<WhatsAppGroup | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await request<{ connection: OperatorConnection }>('/api/operator/connection');
      setConnection(data.connection);
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load the WhatsApp connection.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!['qr', 'connecting', 'error'].includes(connection?.status || '')) return;
    const timer = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(timer);
  }, [connection?.status, load]);

  const pairingCode = async () => {
    setError('');
    setBusy('pairing');
    try {
      const data = await request<{ connection: OperatorConnection }>('/api/operator/pairing', {
        method: 'POST',
        body: JSON.stringify({ phoneNumber: phone }),
      });
      setConnection(data.connection);
      toast.success('Pairing code ready. Enter it in WhatsApp → Linked devices.');
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not request a pairing code.');
    } finally {
      setBusy('');
    }
  };

  const restart = async (clearSession: boolean) => {
    setError('');
    setBusy(clearSession ? 'reset' : 'restart');
    try {
      const data = await request<{ connection: OperatorConnection }>('/api/operator/restart', {
        method: 'POST',
        body: JSON.stringify({ clearSession }),
      });
      setConnection(data.connection);
      toast.success(clearSession ? 'Stored session cleared. Scan or pair again.' : 'Connection restarted.');
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not restart the connection.');
    } finally {
      setBusy('');
    }
  };

  const join = async () => {
    setError('');
    setBusy('join');
    try {
      const data = await request<{ group: WhatsAppGroup; message: string }>('/api/operator/join', {
        method: 'POST',
        body: JSON.stringify({ command }),
      });
      setResult(data.group);
      if (data.group.status === 'joined') toast.success(data.message);
      else toast.error(data.message);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not run the command.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Restricted"
        title="WhatsApp operator console"
        subtitle="Connection and group maintenance for the Quick Ads-owned WhatsApp account. This page is for the operator only and is never shown to advertisers."
      />

      {error && (
        <div className="rounded-medium border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">{error}</div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Linked device" className="lg:col-span-2">
          {loading ? (
            <p className="py-10 text-center text-sm text-default-500">Checking the Ad Service…</p>
          ) : connection ? (
            <div className="flex flex-col gap-5 sm:flex-row">
              <div className="flex h-48 w-48 shrink-0 items-center justify-center rounded-large border border-default-200 bg-white p-2">
                {connection.qrUrl ? (
                  <img src={connection.qrUrl} alt="WhatsApp QR code" className="h-44 w-44" />
                ) : connection.status === 'connected' ? (
                  <CheckCircle2 className="h-16 w-16 text-success" />
                ) : (
                  <QrCode className="h-16 w-16 text-default-300" />
                )}
              </div>
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip size="sm" variant="flat" color={statusColor[connection.status]} className="capitalize">
                    {connection.status}
                  </Chip>
                  {connection.configured ? (
                    <span className="text-xs text-default-500">Service configured</span>
                  ) : (
                    <span className="text-xs text-danger">Set WHATSAPP_SERVICE_URL and the secret</span>
                  )}
                  {connection.registered && <span className="text-xs text-default-500">Session saved on the volume</span>}
                </div>

                {connection.status === 'connected' ? (
                  <p className="mt-3 text-sm text-default-600">
                    Connected{connection.phoneNumber ? <> as <strong>+{connection.phoneNumber}</strong></> : null}. The session
                    persists across Railway restarts, so a new scan is only needed if the device is removed.
                  </p>
                ) : connection.qrUrl ? (
                  <p className="mt-3 text-sm text-default-600">
                    Scan with the Quick Ads phone: WhatsApp → Linked devices → Link a device. If the code expires, restart
                    the connection to generate a fresh one.
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-default-600">
                    No QR is available yet. Restart the connection to request one.
                  </p>
                )}

                {connection.lastConnectedAt && (
                  <p className="mt-2 text-xs text-default-500">Last connected {new Date(connection.lastConnectedAt).toLocaleString()}</p>
                )}
                {connection.lastError && (
                  <p className="mt-2 rounded-medium bg-danger-50 px-3 py-2 text-sm text-danger-700">{connection.lastError}</p>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  <Button size="sm" variant="bordered" startContent={<RefreshCw className="h-3.5 w-3.5" />} isLoading={busy === 'restart'} onPress={() => void restart(false)}>
                    Restart / new QR
                  </Button>
                  <Button size="sm" color="danger" variant="light" startContent={<AlertTriangle className="h-3.5 w-3.5" />} onPress={() => setConfirmReset(true)}>
                    Reset session
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-danger">The Ad Service did not return a status.</p>
          )}
        </Panel>

        <Panel title="Pair with a phone number">
          <div className="flex items-center gap-2 text-sm font-medium"><Smartphone className="h-4 w-4 text-primary" />Pairing code</div>
          <p className="mt-1 text-sm text-default-500">
            Enter the Quick Ads WhatsApp number in international format. Then open WhatsApp → Linked devices → Link with
            phone number and type the code shown here.
          </p>
          <Input
            className="mt-4"
            label="Phone number"
            labelPlacement="outside"
            variant="bordered"
            placeholder="+2348000000000"
            value={phone}
            onValueChange={setPhone}
          />
          <Button
            color="primary"
            size="sm"
            className="mt-4 font-medium"
            startContent={<KeyRound className="h-4 w-4" />}
            isLoading={busy === 'pairing'}
            isDisabled={phone.replace(/\D/g, '').length < 8}
            onPress={() => void pairingCode()}
          >
            Request pairing code
          </Button>

          {connection?.pairingCode && (
            <div className="mt-4 rounded-medium border border-default-200 bg-default-50 p-4 text-center">
              <p className="text-xs uppercase tracking-wide text-default-500">Pairing code</p>
              <p className="mt-1 text-2xl font-semibold tracking-[0.2em]">{connection.pairingCode}</p>
              {connection.pairingPhone && <p className="mt-1 text-xs text-default-500">For +{connection.pairingPhone}</p>}
              {connection.pairingExpiresAt && (
                <p className="mt-1 text-xs text-default-400">
                  Expires {new Date(connection.pairingExpiresAt).toLocaleTimeString()} · request a new code if it lapses
                </p>
              )}
            </div>
          )}

          <div className="mt-4 flex items-start gap-2 text-xs text-default-500">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
            Use one paired session per deployment. Persist <code className="text-[11px]">WHATSAPP_DATA_DIR</code> on a
            Railway volume or the session is lost on redeploy.
          </div>
        </Panel>
      </div>

      <Panel title="Group maintenance">
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium"><Link2 className="h-4 w-4 text-primary" />/join command</div>
            <p className="mt-1 text-sm text-default-500">
              Joining is explicit. Paste an invitation link from a group whose administrators allow Quick Ads to post.
              Groups are recorded as unapproved and without promotion permission until an operator or advertiser reviews
              them.
            </p>
            <Input
              className="mt-4 font-mono text-sm"
              aria-label="Join command"
              variant="bordered"
              value={command}
              onValueChange={setCommand}
              placeholder="/join https://chat.whatsapp.com/INVITATION_CODE"
            />
            <Button
              color="primary"
              size="sm"
              className="mt-3 font-medium"
              isLoading={busy === 'join'}
              isDisabled={!/^\/join\s+\S+/i.test(command.trim())}
              onPress={() => void join()}
            >
              Run command
            </Button>
          </div>

          <div className="rounded-medium border border-default-200 p-4">
            <p className="text-sm font-medium">Result</p>
            {result ? (
              <div className="mt-2 flex flex-col gap-1 text-sm">
                <p className="font-medium">{result.name}</p>
                <p className="text-default-500">Status: <span className="capitalize">{result.status}</span></p>
                {result.memberCount != null && <p className="text-default-500">Members: {result.memberCount}</p>}
                <p className="break-all text-xs text-default-400">{result.inviteUrl}</p>
                <p className="mt-2 text-xs text-default-500">
                  Enable approval and promotions on the group before it can receive campaigns.
                </p>
              </div>
            ) : (
              <p className="mt-2 text-sm text-default-500">No command has run in this session.</p>
            )}
          </div>
        </div>
      </Panel>

      <Modal isOpen={confirmReset} onOpenChange={setConfirmReset} size="sm">
        <ModalContent>
          <ModalHeader>Reset the WhatsApp session?</ModalHeader>
          <ModalBody>
            <p className="text-sm text-default-600">
              This deletes the saved Baileys credentials from the Railway volume. The linked device must be paired again
              before any campaign can send.
            </p>
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setConfirmReset(false)}>Cancel</Button>
            <Button color="danger" isLoading={busy === 'reset'} onPress={() => { setConfirmReset(false); void restart(true); }}>
              Reset session
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
