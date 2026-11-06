'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, FileUp, Plus, Radio, RefreshCw, Search, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar, Button, Checkbox, Chip, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader,
  Select, SelectItem, Switch, Tab, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow, Tabs, Textarea,
} from '@heroui/react';
import { PageHeader, Panel, StatCard } from '@/components/ui';
import { useStore } from '@/lib/store';
import type {
  Campaign, ConsentStatus, Recipient, RecipientCounts, RecipientPagination, WhatsAppGroup,
} from '@/lib/types';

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
  const [tab, setTab] = useState('recipients');
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [counts, setCounts] = useState<RecipientCounts | null>(null);
  const [pagination, setPagination] = useState<RecipientPagination>({ page: 1, pageSize: 25, total: 0, pages: 1 });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ConsentStatus | 'all'>('all');
  const [groups, setGroups] = useState<WhatsAppGroup[]>([]);
  const [recipientModal, setRecipientModal] = useState(false);
  const [groupModal, setGroupModal] = useState(false);
  const [importModal, setImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [importSource, setImportSource] = useState('Authorized contact list');
  const [recipient, setRecipient] = useState({ name: '', phone: '', category: 'customer', optedIn: true });
  const [group, setGroup] = useState({ name: '', inviteUrl: '', permitsPromotions: false });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadRecipients = useCallback(async (page = 1) => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pagination.pageSize),
      status: statusFilter,
    });
    if (debouncedSearch) params.set('search', debouncedSearch);
    const data = await request<{
      recipients: Recipient[];
      pagination: RecipientPagination;
      counts: RecipientCounts;
    }>(`/api/ad-service/recipients?${params.toString()}`);
    setRecipients(data.recipients);
    setPagination(data.pagination);
    setCounts(data.counts);
  }, [debouncedSearch, statusFilter, pagination.pageSize]);

  const loadGroups = useCallback(async () => {
    const data = await request<{ groups: WhatsAppGroup[] }>('/api/ad-service/groups');
    setGroups(data.groups);
  }, []);

  useEffect(() => {
    void loadRecipients(1).catch((caught) => setError(caught instanceof Error ? caught.message : 'Could not load contacts.'));
  }, [loadRecipients]);

  useEffect(() => {
    void loadGroups().catch((caught) => setError(caught instanceof Error ? caught.message : 'Could not load groups.'));
    void refreshCampaigns().catch(() => undefined);
  }, [loadGroups, refreshCampaigns]);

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
      await request<{ recipient: Recipient }>('/api/ad-service/recipients', {
        method: 'POST',
        body: JSON.stringify({
          name: recipient.name,
          phone: recipient.phone,
          category: recipient.category,
          consentStatus: recipient.optedIn ? 'subscribed' : 'pending',
        }),
      });
      setRecipientModal(false);
      setRecipient({ name: '', phone: '', category: 'customer', optedIn: true });
      await loadRecipients(pagination.page);
      toast.success('Recipient added');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add the recipient.');
    } finally {
      setBusy('');
    }
  };

  const importContacts = async () => {
    setError('');
    setBusy('import');
    try {
      const data = await request<{
        job: { imported: number; duplicates: number; invalid: number; total: number };
        counts: RecipientCounts;
      }>('/api/ad-service/recipients/import', {
        method: 'POST',
        body: JSON.stringify({ text: importText, source: importSource }),
      });
      setCounts(data.counts);
      setImportModal(false);
      setImportText('');
      await loadRecipients(1);
      toast.success(
        `Imported ${data.job.imported} of ${data.job.total} · ${data.job.duplicates} duplicates · ${data.job.invalid} invalid`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not import the contacts.');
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
      await loadRecipients(pagination.page);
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
      await loadRecipients(recipients.length === 1 && pagination.page > 1 ? pagination.page - 1 : pagination.page);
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
      await request<{ group: WhatsAppGroup }>('/api/ad-service/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: group.name,
          inviteUrl: group.inviteUrl,
          isApproved: group.permitsPromotions,
          allowsPromotions: group.permitsPromotions,
        }),
      });
      setGroupModal(false);
      setGroup({ name: '', inviteUrl: '', permitsPromotions: false });
      await loadGroups();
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
      await loadGroups().catch(() => undefined);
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
      <PageHeader eyebrow="WhatsApp Ad Service" title="Ad Service" subtitle="Manage consented audiences and approved groups, then monitor every distribution attempt."
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/h5wJ3BcwQCoy2tFMuxE89F/img_17mudEVdBHCrbw-k.jpg" alt="Character on a phone call" />} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={<Users />} label="Consented recipients" value={String(counts?.subscribed ?? 0)} />
        <StatCard icon={<Radio />} label="Joined groups" value={String(groups.filter((item) => item.status === 'joined').length)} />
        <StatCard icon={<RefreshCw />} label="Active campaigns" value={String(activeCampaigns.length)} />
        <StatCard icon={<CheckCircle2 />} label="Delivery receipts" value={String(delivered)} />
      </div>

      {error && <div className="rounded-medium border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">{error}</div>}

      <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(String(key))} color="primary" variant="underlined" classNames={{ tabList: 'gap-4 border-b border-default-200', panel: 'px-0 pt-4' }}>
        <Tab key="recipients" title={`Recipients (${counts?.total ?? recipients.length})`} />
        <Tab key="groups" title={`Groups (${groups.length})`} />
        <Tab key="activity" title={`Campaigns (${campaigns.length})`} />
      </Tabs>

      {tab === 'recipients' && (
        <Panel
          title="Contact directory"
          action={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="bordered" startContent={<FileUp className="h-4 w-4" />} onPress={() => { setError(''); setImportModal(true); }}>
                Import
              </Button>
              <Button size="sm" color="primary" startContent={<Plus className="h-4 w-4" />} onPress={() => { setError(''); setRecipientModal(true); }}>
                Add recipient
              </Button>
            </div>
          }
        >
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              value={search}
              onValueChange={setSearch}
              placeholder="Search name or number"
              variant="bordered"
              size="sm"
              startContent={<Search className="h-4 w-4 text-default-400" />}
              className="sm:max-w-xs"
              isClearable
              onClear={() => setSearch('')}
            />
            <Select
              size="sm"
              aria-label="Filter by consent"
              selectedKeys={[statusFilter]}
              className="sm:w-44"
              onChange={(event) => event.target.value && setStatusFilter(event.target.value as ConsentStatus | 'all')}
            >
              <SelectItem key="all">All consent states</SelectItem>
              <SelectItem key="subscribed">Subscribed</SelectItem>
              <SelectItem key="pending">Pending</SelectItem>
              <SelectItem key="unsubscribed">Unsubscribed</SelectItem>
            </Select>
            <p className="text-xs text-default-500 sm:ml-auto">
              {pagination.total} matching · {counts?.subscribed ?? 0} subscribed
            </p>
          </div>

          <Table aria-label="Recipients" removeWrapper shadow="none" classNames={{ th: 'bg-default-50 first:pl-4', td: 'first:pl-4' }}>
            <TableHeader>
              <TableColumn>RECIPIENT</TableColumn>
              <TableColumn className="hidden md:table-cell">SOURCE</TableColumn>
              <TableColumn className="hidden sm:table-cell">CATEGORY</TableColumn>
              <TableColumn>CONSENT</TableColumn>
              <TableColumn className="hidden lg:table-cell">LAST AD</TableColumn>
              <TableColumn align="end"> </TableColumn>
            </TableHeader>
            <TableBody emptyContent={debouncedSearch || statusFilter !== 'all' ? 'No contacts match this filter.' : 'No recipients yet.'}>
              {recipients.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Avatar name={item.name} size="sm" />
                      <div>
                        <p className="text-sm font-medium">{item.name}</p>
                        <p className="text-xs text-default-500">+{item.phone}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden capitalize md:table-cell">
                    <span className="text-xs text-default-500">{item.source || 'manual'}</span>
                  </TableCell>
                  <TableCell className="hidden capitalize sm:table-cell">{item.category}</TableCell>
                  <TableCell>
                    <Select size="sm" aria-label={`Consent for ${item.name}`} selectedKeys={[item.consentStatus]} isDisabled={busy === `recipient:${item.id}`} className="w-36" onChange={(event) => event.target.value && void setConsent(item, event.target.value as Recipient['consentStatus'])} classNames={{ trigger: 'bg-transparent' }}>
                      <SelectItem key="subscribed" startContent={<span className="h-2 w-2 rounded-full bg-success" />}>Subscribed</SelectItem>
                      <SelectItem key="pending" startContent={<span className="h-2 w-2 rounded-full bg-warning" />}>Pending</SelectItem>
                      <SelectItem key="unsubscribed" startContent={<span className="h-2 w-2 rounded-full bg-danger" />}>Unsubscribed</SelectItem>
                    </Select>
                  </TableCell>
                  <TableCell className="hidden text-xs text-default-500 lg:table-cell">
                    {item.lastSentAt ? new Date(item.lastSentAt).toLocaleDateString() : '—'}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <Button isIconOnly size="sm" variant="light" color="danger" aria-label="Remove recipient" isLoading={busy === `recipient:${item.id}`} onPress={() => void removeRecipient(item)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-default-500">
              Only “Subscribed” contacts can receive campaigns. Unsubscribed and pending contacts are suppressed. Group membership is never treated as private-message consent.
            </p>
            <div className="flex items-center gap-2">
              <Button isIconOnly size="sm" variant="bordered" aria-label="Previous page" isDisabled={pagination.page <= 1} onPress={() => void loadRecipients(pagination.page - 1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-xs text-default-500">Page {pagination.page} of {pagination.pages}</span>
              <Button isIconOnly size="sm" variant="bordered" aria-label="Next page" isDisabled={pagination.page >= pagination.pages} onPress={() => void loadRecipients(pagination.page + 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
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

      <Modal isOpen={importModal} onOpenChange={setImportModal} size="lg">
        <ModalContent>
          <ModalHeader>Import authorized contacts</ModalHeader>
          <ModalBody className="gap-4">
            <Input label="Source" labelPlacement="outside" variant="bordered" value={importSource} onValueChange={setImportSource} placeholder="e.g. Newsletter subscribers, March 2026" />
            <Textarea
              label="Contacts"
              labelPlacement="outside"
              variant="bordered"
              minRows={8}
              value={importText}
              onValueChange={setImportText}
              placeholder={'name, phone, category, consent\nAda, +2348012345678, customer, subscribed\nEmeka, +2348098765432, vip, pending'}
            />
            <div className="rounded-medium bg-default-50 p-3 text-xs text-default-600">
              <p className="flex items-center gap-2 font-medium"><AlertTriangle className="h-3.5 w-3.5 text-warning" />One contact per line</p>
              <p className="mt-1">Comma, semicolon or tab separated. Only rows marked <strong>subscribed / yes / true</strong> become messageable; everything else is stored as pending. Numbers are normalized and duplicates are skipped.</p>
              <p className="mt-1">Never import numbers harvested from group membership — membership is not consent.</p>
            </div>
            {error && <p className="text-sm text-danger">{error}</p>}
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setImportModal(false)}>Cancel</Button>
            <Button color="primary" isLoading={busy === 'import'} isDisabled={!importText.trim()} onPress={() => void importContacts()}>Import contacts</Button>
          </ModalFooter>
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
