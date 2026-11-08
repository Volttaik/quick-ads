'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, ShieldCheck, Upload, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Chip, Input, Select, SelectItem, Textarea } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';
import { compact } from '@/lib/store';

type ContactItem = {
  id: string;
  phone: string;
  maskedPhone: string;
  displayName: string;
  consentStatus: 'subscribed' | 'pending' | 'unsubscribed';
  approvalStatus: 'approved' | 'pending' | 'rejected';
  dndStatus: 'unknown' | 'clear' | 'registered';
  createdAt: string;
};

type Counts = {
  total: number;
  subscribed: number;
  pending: number;
  unsubscribed: number;
  approved: number;
  eligible: number;
  dnd: number;
  suppressed: number;
};

const consentColor = { subscribed: 'success', pending: 'warning', unsubscribed: 'danger' } as const;
const approvalColor = { approved: 'success', pending: 'warning', rejected: 'danger' } as const;

/**
 * The platform-owned shared directory. Advertisers never see this page: it
 * manages consent, approval and DND for the numbers Quick Ads may contact.
 */
export default function AdminContacts() {
  const [items, setItems] = useState<ContactItem[]>([]);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  const [csv, setCsv] = useState('');
  const [groupExport, setGroupExport] = useState<{
    groups: number;
    members: number;
    pendingGroups: number;
    lastExportedAt: string | null;
  } | null>(null);
  const pageSize = 25;

  useEffect(() => {
    fetch('/api/admin/contacts/export', { cache: 'no-store', credentials: 'same-origin' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { groups?: typeof groupExport } | null) => setGroupExport(data?.groups || null))
      .catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ q: query, status: status === 'all' ? '' : status, page: String(page), pageSize: String(pageSize) });
      const response = await fetch(`/api/admin/contacts?${params}`, { cache: 'no-store', credentials: 'same-origin' });
      const data = (await response.json().catch(() => ({}))) as {
        contacts?: { items: ContactItem[]; total: number };
        counts?: Counts;
        error?: string;
      };
      if (!response.ok || !data.contacts) throw new Error(data.error || 'Could not load contacts.');
      setItems(data.contacts.items);
      setTotal(data.contacts.total);
      setCounts(data.counts || null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load contacts.');
    } finally {
      setLoading(false);
    }
  }, [query, status, page]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 300);
    return () => clearTimeout(timer);
  }, [load]);

  const act = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      const response = await fetch('/api/admin/contacts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; imported?: number; invalid?: number };
      if (!response.ok) throw new Error(data.error || 'The contact action failed.');
      toast.success(payload.action === 'import' ? `Imported ${data.imported || 0} contacts${data.invalid ? `; ${data.invalid} invalid` : ''}.` : 'Contact updated');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The contact action failed.');
    } finally {
      setBusy(false);
    }
  };

  const addContact = async () => {
    if (!newPhone.trim()) return;
    await act({ action: 'upsert', phone: newPhone, displayName: newName, consent: true, approve: false, source: 'admin' });
    setNewPhone('');
    setNewName('');
  };

  const importCsv = async () => {
    const contacts = csv
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [phone, name] = line.split(',').map((value) => value.trim());
        return { phone, name, consent: true };
      });
    if (!contacts.length) {
      toast.error('Paste at least one number.');
      return;
    }
    await act({ action: 'import', contacts });
    setCsv('');
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Owner tools"
        title="Network directory"
        subtitle="Search the shared phone database, review consent, approve contacts, record DND status and unsubscribe numbers. Raw numbers stay masked, and advertisers never see this page."
      />

      {counts && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {[
            ['Total', counts.total],
            ['Subscribed', counts.subscribed],
            ['Pending', counts.pending],
            ['Unsubscribed', counts.unsubscribed],
            ['Approved', counts.approved],
            ['Eligible', counts.eligible],
            ['DND', counts.dnd],
            ['Suppressed', counts.suppressed],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-medium border border-default-200 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-default-500">{label}</p>
              <p className="mt-0.5 text-lg font-semibold">{compact(Number(value) || 0)}</p>
            </div>
          ))}
        </div>
      )}

      <Panel
        title="BulkSMS phone groups"
        action={<span className="text-xs text-default-500">{groupExport ? `${groupExport.groups} groups · ${groupExport.members.toLocaleString()} numbers` : ''}</span>}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-xl">
            <p className="text-sm font-medium">Keep the sending account&apos;s groups in step with this database</p>
            <p className="mt-1 text-xs leading-relaxed text-default-500">
              BulkSMS Nigeria has no API for contact groups, so the file below is built from the phone groups here and
              imported once in their dashboard. Every contact added through the platform is already in the file the next
              time you download it.
            </p>
            <p className="mt-2 text-[11px] text-default-400">
              {groupExport?.lastExportedAt
                ? `Last exported ${new Date(groupExport.lastExportedAt).toLocaleString()}`
                : 'Never exported'}
              {groupExport && groupExport.pendingGroups > 0
                ? ` · ${groupExport.pendingGroups} group${groupExport.pendingGroups === 1 ? '' : 's'} changed since`
                : ''}
            </p>
          </div>
          <Button
            color="primary"
            variant="flat"
            className="w-fit font-medium"
            startContent={<Download className="h-4 w-4" />}
            onPress={() => window.location.assign('/api/admin/contacts/export?format=csv')}
          >
            Download group file
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 border-t border-default-100 pt-3 text-[11px] text-default-500">
          <span className="flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5" /> Columns: phone, name, group
          </span>
          <span>Import in BulkSMS → Contacts → Import contacts</span>
        </div>
      </Panel>

      <Panel title="Directory">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row">
          <Input value={query} onValueChange={(value) => { setQuery(value); setPage(1); }} placeholder="Search name or number" variant="bordered" className="sm:max-w-xs" />
          <Select
            aria-label="Consent filter"
            variant="bordered"
            className="sm:max-w-[200px]"
            selectedKeys={[status]}
            onSelectionChange={(keys) => { setStatus(String(Array.from(keys)[0] || 'all')); setPage(1); }}
          >
            <SelectItem key="all">All consent states</SelectItem>
            <SelectItem key="subscribed">Subscribed</SelectItem>
            <SelectItem key="pending">Pending</SelectItem>
            <SelectItem key="unsubscribed">Unsubscribed</SelectItem>
          </Select>
        </div>

        {loading ? (
          <p className="py-10 text-center text-sm text-default-500">Loading contacts…</p>
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-sm text-default-500">No contacts match this filter.</p>
        ) : (
          <div className="flex flex-col divide-y divide-default-100">
            {items.map((contact) => (
              <div key={contact.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{contact.displayName || 'Unnamed contact'}</p>
                  <p className="text-xs text-default-500">{contact.maskedPhone} · added {new Date(contact.createdAt).toLocaleDateString()}</p>
                </div>
                <Chip size="sm" variant="flat" color={consentColor[contact.consentStatus]}>{contact.consentStatus}</Chip>
                <Chip size="sm" variant="flat" color={approvalColor[contact.approvalStatus]}>{contact.approvalStatus}</Chip>
                {contact.dndStatus !== 'unknown' && <Chip size="sm" variant="flat">{contact.dndStatus === 'registered' ? 'DND registered' : 'DND clear'}</Chip>}
                <div className="flex flex-wrap gap-2">
                  {contact.consentStatus !== 'subscribed' && (
                    <Button size="sm" variant="flat" isDisabled={busy} onPress={() => void act({ action: 'upsert', phone: contact.phone, consent: true, approve: false, source: 'owner_confirmed' })}>Record consent</Button>
                  )}
                  {contact.approvalStatus !== 'approved' && (
                    <Button size="sm" variant="flat" color="success" isDisabled={busy} onPress={() => void act({ action: 'approve', phone: contact.phone, approve: true })}>Approve</Button>
                  )}
                  {contact.dndStatus !== 'clear' && (
                    <Button size="sm" variant="flat" isDisabled={busy} onPress={() => void act({ action: 'dnd', phone: contact.phone, status: 'clear' })}>DND clear</Button>
                  )}
                  {contact.consentStatus !== 'unsubscribed' && (
                    <Button size="sm" variant="flat" color="danger" isDisabled={busy} onPress={() => void act({ action: 'suppress', phone: contact.phone })}>Unsubscribe</Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {total > pageSize && (
          <div className="mt-4 flex items-center justify-between text-sm">
            <Button size="sm" variant="flat" isDisabled={page === 1} onPress={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button>
            <span className="text-default-500">Page {page} of {Math.ceil(total / pageSize)}</span>
            <Button size="sm" variant="flat" isDisabled={page * pageSize >= total} onPress={() => setPage((value) => value + 1)}>Next</Button>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Add a contact">
          <div className="flex flex-col gap-3">
            <Input label="Phone number" labelPlacement="outside" variant="bordered" value={newPhone} onValueChange={setNewPhone} placeholder="+234 803 000 0000" />
            <Input label="Name (optional)" labelPlacement="outside" variant="bordered" value={newName} onValueChange={setNewName} />
            <Button color="primary" className="w-fit font-medium" startContent={<UserPlus className="h-4 w-4" />} isLoading={busy} onPress={() => void addContact()}>Add contact</Button>
            <p className="text-xs text-default-500">Adding a number records consent but leaves approval pending until you approve it.</p>
          </div>
        </Panel>

        <Panel title="Import authorized contacts">
          <div className="flex flex-col gap-3">
            <Textarea
              label="One number per line: phone,name"
              labelPlacement="outside"
              variant="bordered"
              minRows={5}
              value={csv}
              onValueChange={setCsv}
              placeholder={'08030000000,Ada Okafor\n+2348030000000,Chidi'}
            />
            <Button color="primary" className="w-fit font-medium" startContent={<Upload className="h-4 w-4" />} isLoading={busy} onPress={() => void importCsv()}>Import contacts</Button>
            <p className="flex items-center gap-1.5 text-xs text-default-500"><ShieldCheck className="h-3.5 w-3.5" />Only import contacts who gave you permission to receive promotional messages. Every import remains subject to approval.</p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
