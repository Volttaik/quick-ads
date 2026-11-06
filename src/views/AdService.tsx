'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, QrCode, Radio, RefreshCw, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar, Button, Card, CardBody, Checkbox, Chip, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader,
  Select, SelectItem, Switch, Tab, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow, Tabs,
} from '@heroui/react';
import { PageHeader, Panel, StatCard } from '@/components/ui';
import { useStore } from '@/lib/store';
import type { Campaign, Recipient, WhatsAppConnection, WhatsAppGroup } from '@/lib/types';

const consentColor = { subscribed: 'success', pending: 'warning', unsubscribed: 'danger' } as const;
const groupColor = { joined: 'success', invited: 'primary', left: 'default', restricted: 'warning', invalid: 'danger' } as const;
const campaignColor = { queued: 'default', running: 'primary', paused: 'warning', completed: 'success', cancelled: 'danger', failed: 'danger' } as const;

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { ...(init?.body ? { 'content-type': 'application/json' } : {}), ...init?.headers } });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string; fields?: Record<string, string> };
  if (!response.ok) throw new Error(data.fields ? Object.values(data.fields)[0] : data.error || 'Request failed.');
  return data;
}

export default function AdService() {
  const { campaigns, refreshCampaigns, campaignAction } = useStore();
  const [tab, setTab] = useState('connection');
  const [connection, setConnection] = useState<WhatsAppConnection | null>(null);
  const [connectionLoading, setConnectionLoading] = useState(true);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [groups, setGroups] = useState<WhatsAppGroup[]>([]);
  const [recipientModal, setRecipientModal] = useState(false);
  const [groupModal, setGroupModal] = useState(false);
  const [recipient, setRecipient] = useState({ name: '', phone: '', category: 'customer', optedIn: true });
  const [group, setGroup] = useState({ name: '', inviteUrl: '', permitsPromotions: false });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const loadConnection = useCallback(async () => {
    try {
      const data = await request<{ connection: WhatsAppConnection }>('/api/ad-service/connection');
      setConnection(data.connection);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load the WhatsApp connection.');
    } finally {
      setConnectionLoading(false);
    }
  }, []);

  const loadContacts = useCallback(async () => {
    const [recipientData, groupData] = await Promise.all([
      request<{ recipients: Recipient[] }>('/api/ad-service/recipients'),
      request<{ groups: WhatsAppGroup[] }>('/api/ad-service/groups'),
    ]);
    setRecipients(recipientData.recipients);
    setGroups(groupData.groups);
  }, []);

  useEffect(() => {
    void loadConnection();
    void loadContacts().catch((caught) => setError(caught instanceof Error ? caught.message : 'Could not load contacts.'));
    void refreshCampaigns().catch(() => undefined);
  }, [loadConnection, loadContacts, refreshCampaigns]);

  useEffect(() => {
    if (!['qr', 'connecting', 'error'].includes(connection?.status || '')) return;
    const timer = window.setInterval(() => void loadConnection(), 5000);
    return () => window.clearInterval(timer);
  }, [connection?.status, loadConnection]);

  useEffect(() => {
    if (!campaigns.some((campaign) => ['queued', 'running', 'paused'].includes(campaign.status))) return;
    const timer = window.setInterval(() => void refreshCampaigns().catch(() => undefined), 5000);
    return () => window.clearInterval(timer);
  }, [campaigns, refreshCampaigns]);

  const activeCampaigns = campaigns.filter((campaign) => ['queued', 'running', 'paused'].includes(campaign.status));
  const delivered = useMemo(() => campaigns.reduce((sum, campaign) => sum + campaign.delivered, 0), [campaigns]);

  const addRecipient = async () => {
    setError('');
    setBusy('recipient');
    try {
      const data = await request<{ recipient: Recipient }>('/api/ad-service/recipients', {
        method: 'POST',
        body: JSON.stringify({
          name: recipient.name,
          phone: recipient.phone,
          category: recipient.category,
          consentStatus: recipient.optedIn ? 'subscribed' : 'pending',
        }),
      });
      setRecipients((current) => [data.recipient, ...current]);
      setRecipientModal(false);
      setRecipient({ name: '', phone: '', category: 'customer', optedIn: true });
      toast.success('Recipient added');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add the recipient.');
    } finally {
      setBusy('');
    }
  };

  const setConsent = async (item: Recipient, status: Recipient['consentStatus']) => {
    setBusy(`recipient:${item.id}`);
    try {
      const data = await request<{ recipient: Recipient }>(`/api/ad-service/recipients/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ consentStatus: status }),
      });
      setRecipients((current) => current.map((currentItem) => (currentItem.id === item.id ? data.recipient : currentItem)));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not change consent.');
    } finally {
      setBusy('');
    }
  };

  const removeRecipient = async (item: Recipient) => {
    setBusy(`recipient:${item.id}`);
    try {
      await request(`/api/ad-service/recipients/${item.id}`, { method: 'DELETE' });
      setRecipients((current) => current.filter((currentItem) => currentItem.id !== item.id));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not remove the recipient.');
    } finally {
      setBusy('');
    }
  };

  const addGroup = async () => {
    setError('');
    setBusy('group');
    try {
      const data = await request<{ group: WhatsAppGroup }>('/api/ad-service/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: group.name,
          inviteUrl: group.inviteUrl,
          isApproved: group.permitsPromotions,
          allowsPromotions: group.permitsPromotions,
        }),
      });
      setGroups((current) => [data.group, ...current]);
      setGroupModal(false);
      setGroup({ name: '', inviteUrl: '', permitsPromotions: false });
      toast.success('Group saved. Ask the Ad Service to join it before use.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save the group.');
    } finally {
      setBusy('');
    }
  };

  const joinGroup = async (item: WhatsAppGroup) => {
    setBusy(`group:${item.id}`);
    try {
      const data = await request<{ group: WhatsAppGroup }>(`/api/ad-service/groups/${item.id}/join`, { method: 'POST' });
      setGroups((current) => current.map((currentItem) => (currentItem.id === item.id ? data.group : currentItem)));
      toast.success(data.group.status === 'joined' ? 'Ad Service joined the group' : `Join result: ${data.group.status}`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'The Ad Service could not join the group.');
    } finally {
      setBusy('');
    }
  };

  const updateGroup = async (item: WhatsAppGroup, input: { isApproved?: boolean; allowsPromotions?: boolean }) => {
    setBusy(`group:${item.id}`);
    try {
      const data = await request<{ group: WhatsAppGroup }>(`/api/ad-service/groups/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
      setGroups((current) => current.map((currentItem) => (currentItem.id === item.id ? data.group : currentItem)));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not update the group.');
    } finally {
      setBusy('');
    }
  };

  const removeGroup = async (item: WhatsAppGroup) => {
    setBusy(`group:${item.id}`);
    try {
      await request(`/api/ad-service/groups/${item.id}`, { method: 'DELETE' });
      setGroups((current) => current.filter((currentItem) => currentItem.id !== item.id));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not remove the group.');
    } finally {
      setBusy('');
    }
  };

  const control = async (campaign: Campaign, action: 'start' | 'pause' | 'resume' | 'cancel') => {
    setBusy(`campaign:${campaign.id}`);
    try {
      await campaignAction(campaign.id, action);
      toast.success(`Campaign ${action === 'start' ? 'started' : action === 'cancel' ? 'cancelled' : `${action}d`}`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not control the campaign.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="WhatsApp Ad Service" title="Ad Service" subtitle="Connect WhatsApp, manage consented audiences and monitor every distribution attempt."
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/h5wJ3BcwQCoy2tFMuxE89F/img_17mudEVdBHCrbw-k.jpg" alt="Character on a phone call" />} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={<Users />} label="Consented recipients" value={String(recipients.filter((item) => item.consentStatus === 'subscribed').length)} />
        <StatCard icon={<Radio />} label="Joined groups" value={String(groups.filter((item) => item.status === 'joined').length)} />
        <StatCard icon={<RefreshCw />} label="Active campaigns" value={String(activeCampaigns.length)} />
        <StatCard icon={<CheckCircle2 />} label="Delivery receipts" value={String(delivered)} />
      </div>

      {error && <div className="rounded-medium border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">{error}</div>}

      <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(String(key))} color="primary" variant="underlined" classNames={{ tabList: 'gap-4 border-b border-default-200', panel: 'px-0 pt-4' }}>
        <Tab key="connection" title="Connection" />
        <Tab key="recipients" title={`Recipients (${recipients.length})`} />
        <Tab key="groups" title={`Groups (${groups.length})`} />
        <Tab key="activity" title={`Campaigns (${campaigns.length})`} />
      </Tabs>

      {tab === 'connection' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title="WhatsApp connection" className="lg:col-span-2">
            {connectionLoading ? <p className="py-10 text-center text-sm text-default-500">Checking the Ad Service…</p> : connection ? (
              <div className="flex flex-col gap-4 sm:flex-row">
                <div className="flex h-48 w-48 shrink-0 items-center justify-center rounded-large border border-default-200 bg-default-50">
                  {connection.qrDataUrl ? <img src={connection.qrDataUrl} alt="WhatsApp QR code" className="h-44 w-44" /> : connection.status === 'connected' ? <CheckCircle2 className="h-16 w-16 text-success" /> : <QrCode className="h-16 w-16 text-default-300" />}
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2"><Chip size="sm" color={connection.status === 'connected' ? 'success' : connection.status === 'qr' ? 'warning' : connection.status === 'unavailable' ? 'default' : 'danger'} variant="flat" className="capitalize">{connection.status}</Chip>{connection.configured && <span className="text-xs text-default-500">Configured</span>}</div>
                  <p className="mt-3 text-sm text-default-600">Scan the QR code from WhatsApp → Linked devices. Sessions persist across service restarts using the Railway volume.</p>
                  {connection.phoneNumber && <p className="mt-2 text-sm">Connected number: <strong>{connection.phoneNumber}</strong></p>}
                  {connection.lastConnectedAt && <p className="text-xs text-default-500">Last connected {new Date(connection.lastConnectedAt).toLocaleString()}</p>}
                  {connection.lastError && <p className="mt-2 rounded-medium bg-danger-50 px-3 py-2 text-sm text-danger-700">{connection.lastError}</p>}
                  <Button size="sm" variant="bordered" className="mt-4" startContent={<RefreshCw className="h-3.5 w-3.5" />} isLoading={busy === 'connection'} onPress={() => { setBusy('connection'); void loadConnection().finally(() => setBusy('')); }}>Refresh status</Button>
                </div>
              </div>
            ) : <p className="text-sm text-danger">The Ad Service did not return a status.</p>}
          </Panel>
          <Panel title="Service notes">
            <ul className="space-y-3 text-sm text-default-600">
              <li className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />The service must be deployed and configured with <code className="text-xs">WHATSAPP_SERVICE_URL</code> and the shared HMAC secret.</li>
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />Messages are sent only to opted-in recipients and joined, approved groups.</li>
              <li className="flex gap-2"><Radio className="mt-0.5 h-4 w-4 shrink-0 text-primary" />Delivery is marked only after a Baileys receipt event.</li>
            </ul>
          </Panel>
        </div>
      )}

      {tab === 'recipients' && (
        <Panel title="Recipient consent" action={<Button size="sm" color="primary" startContent={<Plus className="h-4 w-4" />} onPress={() => { setError(''); setRecipientModal(true); }}>Add recipient</Button>}>
          <Table aria-label="Recipients" removeWrapper shadow="none" classNames={{ th: 'bg-default-50 first:pl-4', td: 'first:pl-4' }}>
            <TableHeader><TableColumn>RECIPIENT</TableColumn><TableColumn className="hidden sm:table-cell">CATEGORY</TableColumn><TableColumn>CONSENT</TableColumn><TableColumn align="end"> </TableColumn></TableHeader>
            <TableBody emptyContent="No recipients yet.">
              {recipients.map((item) => (
                <TableRow key={item.id}>
                  <TableCell><div className="flex items-center gap-2"><Avatar name={item.name} size="sm" /><div><p className="text-sm font-medium">{item.name}</p><p className="text-xs text-default-500">+{item.phone}</p></div></div></TableCell>
                  <TableCell className="hidden capitalize sm:table-cell">{item.category}</TableCell>
                  <TableCell>
                    <Select size="sm" aria-label={`Consent for ${item.name}`} selectedKeys={[item.consentStatus]} isDisabled={busy === `recipient:${item.id}`} className="w-36" onChange={(event) => event.target.value && void setConsent(item, event.target.value as Recipient['consentStatus'])} classNames={{ trigger: 'bg-transparent' }}>
                      <SelectItem key="subscribed" startContent={<span className="h-2 w-2 rounded-full bg-success" />}>Subscribed</SelectItem>
                      <SelectItem key="pending" startContent={<span className="h-2 w-2 rounded-full bg-warning" />}>Pending</SelectItem>
                      <SelectItem key="unsubscribed" startContent={<span className="h-2 w-2 rounded-full bg-danger" />}>Unsubscribed</SelectItem>
                    </Select>
                  </TableCell>
                  <TableCell><div className="flex justify-end"><Button isIconOnly size="sm" variant="light" color="danger" aria-label="Remove recipient" isLoading={busy === `recipient:${item.id}`} onPress={() => void removeRecipient(item)}><Trash2 className="h-4 w-4" /></Button></div></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-4 text-xs text-default-500">Only “Subscribed” recipients can be selected for campaigns. Group membership is never treated as private-message consent.</p>
        </Panel>
      )}

      {tab === 'groups' && (
        <Panel title="Approved groups" action={<Button size="sm" color="primary" startContent={<Plus className="h-4 w-4" />} onPress={() => { setError(''); setGroupModal(true); }}>Add group</Button>}>
          <Table aria-label="Groups" removeWrapper shadow="none" classNames={{ th: 'bg-default-50 first:pl-4', td: 'first:pl-4' }}>
            <TableHeader><TableColumn>GROUP</TableColumn><TableColumn>STATUS</TableColumn><TableColumn className="hidden md:table-cell">APPROVED</TableColumn><TableColumn className="hidden md:table-cell">PROMOTIONS</TableColumn><TableColumn align="end"> </TableColumn></TableHeader>
            <TableBody emptyContent="No groups saved yet.">
              {groups.map((item) => (
                <TableRow key={item.id}>
                  <TableCell><div><p className="text-sm font-medium">{item.name}</p><p className="max-w-[220px] truncate text-xs text-default-400">{item.inviteUrl}</p></div></TableCell>
                  <TableCell><Chip size="sm" variant="flat" color={groupColor[item.status]} className="capitalize">{item.status}</Chip></TableCell>
                  <TableCell className="hidden md:table-cell"><Switch size="sm" aria-label={`Approve ${item.name}`} isSelected={item.isApproved} isDisabled={busy === `group:${item.id}`} onValueChange={(value) => void updateGroup(item, { isApproved: value })} /></TableCell>
                  <TableCell className="hidden md:table-cell"><Switch size="sm" aria-label={`Promotions for ${item.name}`} isSelected={item.allowsPromotions} isDisabled={busy === `group:${item.id}`} onValueChange={(value) => void updateGroup(item, { allowsPromotions: value })} /></TableCell>
                  <TableCell><div className="flex justify-end gap-1">
                    {item.status !== 'joined' && <Button size="sm" variant="light" className="h-7 px-2 text-primary" isLoading={busy === `group:${item.id}`} onPress={() => void joinGroup(item)}>Join</Button>}
                    <Button isIconOnly size="sm" variant="light" color="danger" aria-label="Remove group" isLoading={busy === `group:${item.id}`} onPress={() => void removeGroup(item)}><Trash2 className="h-4 w-4" /></Button>
                  </div></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-4 text-xs text-default-500">Joining requires the connected WhatsApp account and a valid invitation. Restricted groups or expired links are recorded instead of bypassed. Promotions can only be enabled for groups whose administrators permit them.</p>
        </Panel>
      )}

      {tab === 'activity' && (
        <Panel title="Campaign history">
          <Table aria-label="Campaigns" removeWrapper shadow="none" classNames={{ th: 'bg-default-50 first:pl-4', td: 'first:pl-4' }}>
            <TableHeader><TableColumn>CAMPAIGN</TableColumn><TableColumn>STATUS</TableColumn><TableColumn className="hidden sm:table-cell">RESULTS</TableColumn><TableColumn align="end"> </TableColumn></TableHeader>
            <TableBody emptyContent="No campaigns yet.">
              {campaigns.map((campaign) => (
                <TableRow key={campaign.id}>
                  <TableCell><div><p className="max-w-[260px] truncate text-sm font-medium">{campaign.adTitle || campaign.id.slice(0, 8)}</p><p className="text-xs text-default-400">{new Date(campaign.createdAt).toLocaleString()}</p>{campaign.lastError && <p className="max-w-[320px] truncate text-xs text-danger">{campaign.lastError}</p>}</div></TableCell>
                  <TableCell><Chip size="sm" variant="flat" color={campaignColor[campaign.status]} className="capitalize">{campaign.status}</Chip></TableCell>
                  <TableCell className="hidden text-xs text-default-500 sm:table-cell">{campaign.sent} sent · {campaign.delivered} delivered · {campaign.failed} failed</TableCell>
                  <TableCell><div className="flex justify-end gap-1">
                    {campaign.status === 'queued' && <Button size="sm" variant="light" className="h-7 px-2 text-primary" isLoading={busy === `campaign:${campaign.id}`} onPress={() => void control(campaign, 'start')}>Start</Button>}
                    {campaign.status === 'running' && <Button size="sm" variant="light" className="h-7 px-2" isLoading={busy === `campaign:${campaign.id}`} onPress={() => void control(campaign, 'pause')}>Pause</Button>}
                    {campaign.status === 'paused' && <Button size="sm" variant="light" className="h-7 px-2" isLoading={busy === `campaign:${campaign.id}`} onPress={() => void control(campaign, 'resume')}>Resume</Button>}
                    {['queued', 'running', 'paused'].includes(campaign.status) && <Button size="sm" variant="light" color="danger" className="h-7 px-2" isLoading={busy === `campaign:${campaign.id}`} onPress={() => void control(campaign, 'cancel')}>Cancel</Button>}
                  </div></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}

      <Modal isOpen={recipientModal} onOpenChange={setRecipientModal} size="sm">
        <ModalContent>
          <ModalHeader>Add recipient</ModalHeader>
          <ModalBody className="gap-4">
            <Input label="Name" labelPlacement="outside" variant="bordered" value={recipient.name} onValueChange={(value) => setRecipient({ ...recipient, name: value })} />
            <Input label="Phone (country code)" labelPlacement="outside" variant="bordered" placeholder="+2348000000000" value={recipient.phone} onValueChange={(value) => setRecipient({ ...recipient, phone: value })} />
            <Select label="Category" labelPlacement="outside" variant="bordered" selectedKeys={[recipient.category]} onChange={(event) => event.target.value && setRecipient({ ...recipient, category: event.target.value })}>
              {['customer', 'lead', 'vip', 'partner'].map((category) => <SelectItem key={category} className="capitalize">{category}</SelectItem>)}
            </Select>
            <Checkbox size="sm" isSelected={recipient.optedIn} onValueChange={(value) => setRecipient({ ...recipient, optedIn: value })}>This person explicitly agreed to receive advertising messages</Checkbox>
            {!recipient.optedIn && <p className="text-xs text-warning-600">Without explicit consent the recipient is saved as pending and cannot be messaged.</p>}
          </ModalBody>
          <ModalFooter><Button variant="light" onPress={() => setRecipientModal(false)}>Cancel</Button><Button color="primary" isLoading={busy === 'recipient'} isDisabled={!recipient.name || !recipient.phone} onPress={() => void addRecipient()}>Add recipient</Button></ModalFooter>
        </ModalContent>
      </Modal>

      <Modal isOpen={groupModal} onOpenChange={setGroupModal} size="sm">
        <ModalContent>
          <ModalHeader>Save a WhatsApp group</ModalHeader>
          <ModalBody className="gap-4">
            <Input label="Group name" labelPlacement="outside" variant="bordered" value={group.name} onValueChange={(value) => setGroup({ ...group, name: value })} />
            <Input label="Invitation link" labelPlacement="outside" variant="bordered" placeholder="https://chat.whatsapp.com/…" value={group.inviteUrl} onValueChange={(value) => setGroup({ ...group, inviteUrl: value })} />
            <Checkbox size="sm" isSelected={group.permitsPromotions} onValueChange={(value) => setGroup({ ...group, permitsPromotions: value })}>The group’s administrators permit promotional messages and I am authorised to post there</Checkbox>
            <p className="text-xs text-default-500">Do not enable this for groups that prohibit advertising. Quick Ads will not bypass administrator or platform restrictions.</p>
          </ModalBody>
          <ModalFooter><Button variant="light" onPress={() => setGroupModal(false)}>Cancel</Button><Button color="primary" isLoading={busy === 'group'} isDisabled={!group.name || !group.inviteUrl} onPress={() => void addGroup()}>Save group</Button></ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
