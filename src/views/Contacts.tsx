'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileUp,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button, Chip, Input } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';
import { parseContactFile } from '@/lib/contacts/parse';
import { displayPhone, normalizePhone } from '@/lib/sms/phone';

type PersonalContactItem = {
  id: string;
  name: string;
  phone: string;
  source: string;
  createdAt: string;
};

type ReviewStatus = 'new' | 'duplicate' | 'invalid' | 'missing';

type ReviewRow = {
  key: string;
  name: string;
  rawPhone: string;
  phone: string | null;
  status: ReviewStatus;
  selected: boolean;
};

type PickerContact = { name?: string[]; tel?: string[] };
type ContactsManager = {
  select: (properties: string[], options: { multiple: boolean }) => Promise<PickerContact[]>;
};

function contactsManager(): ContactsManager | null {
  if (typeof navigator === 'undefined') return null;
  const candidate = (navigator as Navigator & { contacts?: ContactsManager }).contacts;
  return candidate && typeof candidate.select === 'function' ? candidate : null;
}

/** Rounds the shared network down to a clean, honest "N+" figure. */
function reachLabel(count: number) {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count < 1000) return count.toLocaleString('en-NG');
  return `${(Math.floor(count / 100) * 100).toLocaleString('en-NG')}+`;
}

const statusMeta: Record<ReviewStatus, { label: string; color: 'success' | 'warning' | 'danger' | 'default' }> = {
  new: { label: 'Ready', color: 'success' },
  duplicate: { label: 'Already saved', color: 'warning' },
  invalid: { label: 'Invalid number', color: 'danger' },
  missing: { label: 'No phone number', color: 'default' },
};

export default function Contacts() {
  const [items, setItems] = useState<PersonalContactItem[]>([]);
  const [stats, setStats] = useState({ total: 0, eligible: 0 });
  const [network, setNetwork] = useState({ reach: 0, total: 0 });
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [nativeSupported, setNativeSupported] = useState(false);

  const [reviewOpen, setReviewOpen] = useState(false);
  const [review, setReview] = useState<ReviewRow[]>([]);
  const [source, setSource] = useState<'device' | 'csv' | 'vcf'>('device');
  const [consent, setConsent] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const existingPhones = useRef<Set<string> | null>(null);
  const pageSize = 25;

  useEffect(() => {
    setNativeSupported(Boolean(contactsManager()));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ q: query, page: String(page), pageSize: String(pageSize) });
      const response = await fetch(`/api/contacts?${params}`, { cache: 'no-store', credentials: 'same-origin' });
      const data = (await response.json().catch(() => ({}))) as {
        personal?: { items: PersonalContactItem[]; total: number; eligible: number };
        network?: { reach: number; total: number };
        error?: string;
      };
      if (!response.ok || !data.personal) throw new Error(data.error || 'Could not load your contacts.');
      setItems(data.personal.items);
      setTotal(data.personal.total);
      setStats({ total: data.personal.total, eligible: data.personal.eligible });
      setNetwork(data.network || { reach: 0, total: 0 });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load your contacts.');
    } finally {
      setLoading(false);
    }
  }, [query, page]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load]);

  const buildReview = async (raw: Array<{ name: string; phone: string }>, importSource: 'device' | 'csv' | 'vcf') => {
    if (!raw.length) {
      toast.error('No contacts were selected.');
      return;
    }
    let existing = existingPhones.current;
    if (!existing) {
      const response = await fetch('/api/contacts/phones', { cache: 'no-store', credentials: 'same-origin' });
      const data = (await response.json().catch(() => ({}))) as { phones?: string[] };
      existing = new Set(data.phones || []);
      existingPhones.current = existing;
    }

    const limited = raw.slice(0, 5000);
    const seen = new Set<string>();
    const rows: ReviewRow[] = limited.map((item, index) => {
      const rawPhone = String(item.phone || '').trim();
      const phone = normalizePhone(rawPhone);
      let status: ReviewStatus = 'new';
      if (!rawPhone) status = 'missing';
      else if (!phone) status = 'invalid';
      else if (existing.has(phone)) status = 'duplicate';
      else if (seen.has(phone)) status = 'duplicate';
      if (phone) seen.add(phone);
      return {
        key: `${index}-${phone || rawPhone}`,
        name: String(item.name || '').slice(0, 120),
        rawPhone,
        phone,
        status,
        selected: status === 'new',
      };
    });

    setSource(importSource);
    setReview(rows);
    setConsent(false);
    setProgress(0);
    setReviewOpen(true);
    if (raw.length > limited.length) {
      toast.message(`Showing the first ${limited.length.toLocaleString()} contacts. Import the rest in another batch.`);
    }
  };

  const pickFromDevice = async () => {
    const manager = contactsManager();
    if (!manager) {
      toast.error('This browser cannot open your contacts. Upload a CSV or VCF file instead.');
      return;
    }
    setBusy(true);
    try {
      const picked = await manager.select(['name', 'tel'], { multiple: true });
      const raw = picked.flatMap((contact) => {
        const name = Array.isArray(contact.name) ? contact.name[0] || '' : '';
        const numbers = Array.isArray(contact.tel) ? contact.tel : [];
        return numbers.length ? numbers.map((tel) => ({ name, phone: tel })) : [{ name, phone: '' }];
      });
      await buildReview(raw, 'device');
    } catch (error) {
      // The user closing the picker is not an error.
      if ((error as Error)?.name !== 'AbortError') {
        toast.error('The contact picker could not open. You can import a file instead.');
      }
    } finally {
      setBusy(false);
    }
  };

  const readFile = async (file: File) => {
    setBusy(true);
    try {
      const text = await file.text();
      const parsed = parseContactFile(text, file.name);
      await buildReview(parsed, file.name.toLowerCase().endsWith('.vcf') ? 'vcf' : 'csv');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That file could not be read.');
    } finally {
      setBusy(false);
    }
  };

  const resetImport = () => {
    setReviewOpen(false);
    setReview([]);
    setConsent(false);
    setImporting(false);
    setProgress(0);
    if (fileInput.current) fileInput.current.value = '';
  };

  const selected = review.filter((row) => row.selected && row.phone);
  const selectedCount = selected.length;
  const newCount = review.filter((row) => row.status === 'new').length;
  const duplicateCount = review.filter((row) => row.status === 'duplicate').length;
  const invalidCount = review.filter((row) => row.status === 'invalid' || row.status === 'missing').length;

  const confirmImport = async () => {
    if (!consent) {
      toast.error('Confirm that you have permission to contact these people.');
      return;
    }
    if (!selectedCount) {
      toast.error('Select at least one valid contact to import.');
      return;
    }
    setImporting(true);
    setProgress(0);
    let imported = 0;
    let duplicates = 0;
    let invalid = 0;
    try {
      const batches: ReviewRow[][] = [];
      for (let index = 0; index < selected.length; index += 500) {
        batches.push(selected.slice(index, index + 500));
      }
      for (let index = 0; index < batches.length; index++) {
        const response = await fetch('/api/contacts/import', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            contacts: batches[index].map((row) => ({ name: row.name, phone: row.phone })),
            consent: true,
            source,
          }),
        });
        const data = (await response.json().catch(() => ({}))) as {
          imported?: number;
          duplicates?: number;
          invalid?: number;
          error?: string;
        };
        if (!response.ok) throw new Error(data.error || 'The import failed.');
        imported += data.imported || 0;
        duplicates += data.duplicates || 0;
        invalid += data.invalid || 0;
        setProgress(Math.round(((index + 1) / batches.length) * 100));
      }
      existingPhones.current = null;
      const parts = [`${imported.toLocaleString()} contact${imported === 1 ? '' : 's'} imported`];
      if (duplicates) parts.push(`${duplicates.toLocaleString()} already saved`);
      if (invalid) parts.push(`${invalid.toLocaleString()} skipped`);
      toast.success(parts.join(' · '));
      resetImport();
      await load();
    } catch (error) {
      toast.error(
        `${error instanceof Error ? error.message : 'The import failed.'}${
          imported ? ` ${imported.toLocaleString()} were saved before the interruption.` : ''
        }`,
      );
      existingPhones.current = null;
      await load();
    } finally {
      setImporting(false);
    }
  };

  const removeContact = async (id: string) => {
    setBusy(true);
    try {
      const response = await fetch(`/api/contacts/${id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'That contact could not be removed.');
      toast.success('Contact removed from your list.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That contact could not be removed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Your audience"
        title="Contacts"
        subtitle="Reach the Quick Ads network, and bring your own contacts so they hear from you first."
      />

      <Panel className="overflow-hidden">
        <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
          <div className="relative shrink-0">
            <div className="absolute inset-0 bg-orange-500/20 blur-2xl" aria-hidden />
            <div className="relative grid h-40 w-40 place-items-center border border-orange-200/80 bg-orange-50 p-2 shadow-lg shadow-orange-500/10 sm:h-48 sm:w-48 dark:border-orange-500/30 dark:bg-content1">
              <img src="/logo.png" alt="Quick Ads" className="h-full w-full object-contain" />
            </div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-3 text-center sm:text-left">
            <div>
              <p className="text-4xl font-semibold tracking-tight sm:text-5xl">{reachLabel(network.reach)}</p>
              <p className="mt-1 text-lg font-medium">People You Can Reach</p>
            </div>
            <p className="max-w-lg text-sm leading-relaxed text-default-500">
              Access a growing network of people you can reach through Quick Ads. Your package draws from this
              audience after your own imported contacts.
            </p>
            <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
              <Chip size="sm" variant="flat" startContent={<ShieldCheck className="h-3.5 w-3.5" />}>
                Network numbers stay private
              </Chip>
              <Chip size="sm" variant="flat" startContent={<Users className="h-3.5 w-3.5" />}>
                {stats.total.toLocaleString()} in your list
              </Chip>
            </div>
            <p className="text-[11px] leading-relaxed text-default-400">
              Reach is an aggregate figure, not a guarantee of delivery for every campaign.
            </p>
          </div>
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel
          title="Your imported contacts"
          action={
            <span className="text-xs text-default-500">
              {stats.total.toLocaleString()} saved · {stats.eligible.toLocaleString()} reachable now
            </span>
          }
        >
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Input
              aria-label="Search your contacts"
              value={query}
              onValueChange={(value) => {
                setQuery(value);
                setPage(1);
              }}
              placeholder="Search name or number"
              variant="bordered"
              startContent={<Search className="h-4 w-4 text-default-400" />}
              className="sm:max-w-xs"
            />
            <Button
              className="sm:ml-auto"
              color="primary"
              variant="flat"
              startContent={<Upload className="h-4 w-4" />}
              onPress={() => void pickFromDevice()}
              isLoading={busy}
            >
              Import contacts
            </Button>
          </div>

          {loading ? (
            <p className="py-10 text-center text-sm text-default-500">Loading your contacts…</p>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <span className="grid h-11 w-11 place-items-center rounded-full bg-orange-50 text-primary dark:bg-orange-950/40">
                <Users className="h-5 w-5" />
              </span>
              <p className="text-sm font-medium">
                {query ? 'No contacts match that search.' : 'Your list is empty'}
              </p>
              <p className="max-w-sm text-xs leading-relaxed text-default-500">
                {query
                  ? 'Try a different name or number.'
                  : 'Import contacts from your phone and they will be the first people your advertisements reach.'}
              </p>
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-default-100">
              {items.map((contact) => (
                <div key={contact.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-orange-50 text-xs font-semibold uppercase text-primary dark:bg-orange-950/40">
                    {(contact.name || '?').slice(0, 1)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{contact.name || 'Unnamed contact'}</p>
                    <p className="text-xs text-default-500">
                      {displayPhone(contact.phone)} · added {new Date(contact.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="light"
                    aria-label={`Remove ${contact.name || 'contact'}`}
                    isDisabled={busy}
                    onPress={() => void removeContact(contact.id)}
                  >
                    <Trash2 className="h-4 w-4 text-default-400" />
                  </Button>
                </div>
              ))}
            </div>
          )}

          {total > pageSize && (
            <div className="mt-4 flex items-center justify-between text-sm">
              <Button size="sm" variant="flat" isDisabled={page === 1} onPress={() => setPage((value) => Math.max(1, value - 1))}>
                Previous
              </Button>
              <span className="text-default-500">
                Page {page} of {Math.ceil(total / pageSize)}
              </span>
              <Button size="sm" variant="flat" isDisabled={page * pageSize >= total} onPress={() => setPage((value) => value + 1)}>
                Next
              </Button>
            </div>
          )}
        </Panel>

        <Panel title="Import your contacts">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2 rounded-large border border-default-200 bg-default-50/70 p-4">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-primary shadow-sm dark:bg-content1">
                <Smartphone className="h-5 w-5" />
              </span>
              <p className="text-sm font-medium">Bring your existing audience to Quick Ads</p>
              <p className="text-xs leading-relaxed text-default-500">
                Imported contacts are prioritised when we send your advertisements — they receive your campaign
                before the wider network.
              </p>
              <Button
                color="primary"
                className="mt-1 w-full font-medium"
                startContent={<Users className="h-4 w-4" />}
                onPress={() => void pickFromDevice()}
                isLoading={busy}
              >
                Choose from my contacts
              </Button>
              <Button
                variant="flat"
                className="w-full font-medium"
                startContent={<FileUp className="h-4 w-4" />}
                onPress={() => fileInput.current?.click()}
                isDisabled={busy}
              >
                Upload CSV or VCF
              </Button>
              <input
                ref={fileInput}
                type="file"
                accept=".vcf,.vcard,.csv,text/vcard,text/csv"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void readFile(file);
                }}
              />
              <p className="text-[11px] leading-relaxed text-default-400">
                {nativeSupported
                  ? 'Your browser will ask which contacts to share. Only the ones you pick are read.'
                  : 'This browser cannot open your address book directly. Export your contacts as a CSV or VCF file and upload it here.'}
              </p>
            </div>
            <p className="flex items-start gap-2 text-[11px] leading-relaxed text-default-500">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              Only import people who agreed to receive your promotional messages. Opt-outs, DND registrations and
              frequency limits still apply, and your list is never visible to other advertisers.
            </p>
          </div>
        </Panel>
      </div>

      {reviewOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-sm sm:items-center sm:p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Review contacts before importing"
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-large border border-default-200 bg-background shadow-xl sm:rounded-large"
          >
            <div className="flex items-start justify-between gap-3 border-b border-default-100 px-4 py-3">
              <div>
                <p className="text-base font-semibold">Review your contacts</p>
                <p className="text-xs text-default-500">
                  {review.length.toLocaleString()} found · {newCount.toLocaleString()} ready ·{' '}
                  {duplicateCount.toLocaleString()} already saved · {invalidCount.toLocaleString()} skipped
                </p>
              </div>
              <Button isIconOnly size="sm" variant="light" aria-label="Close" onPress={resetImport} isDisabled={importing}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3">
              <div className="flex items-center justify-between gap-2 pb-2 text-xs text-default-500">
                <span>{selectedCount.toLocaleString()} selected</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="font-medium text-primary"
                    onClick={() =>
                      setReview((rows) => rows.map((row) => ({ ...row, selected: row.status === 'new' })))
                    }
                  >
                    Select all ready
                  </button>
                  <button
                    type="button"
                    className="font-medium text-default-500"
                    onClick={() => setReview((rows) => rows.map((row) => ({ ...row, selected: false })))}
                  >
                    Clear
                  </button>
                </div>
              </div>

              <ul className="flex flex-col divide-y divide-default-100">
                {review.map((row) => (
                  <li key={row.key} className="flex items-center gap-3 py-2.5">
                    <button
                      type="button"
                      aria-label={row.selected ? 'Remove from import' : 'Add to import'}
                      aria-pressed={row.selected}
                      disabled={!row.phone}
                      onClick={() =>
                        setReview((rows) =>
                          rows.map((item) => (item.key === row.key ? { ...item, selected: !item.selected } : item)),
                        )
                      }
                      className={`grid h-6 w-6 shrink-0 place-items-center rounded-small border transition-colors ${
                        row.selected
                          ? 'border-primary bg-primary text-white'
                          : 'border-default-300 text-transparent'
                      } ${row.phone ? '' : 'opacity-40'}`}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{row.name || 'Unnamed contact'}</p>
                      <p className="text-xs text-default-500">
                        {row.phone ? displayPhone(row.phone) : row.rawPhone || 'No number'}
                      </p>
                    </div>
                    <Chip size="sm" variant="flat" color={statusMeta[row.status].color}>
                      {statusMeta[row.status].label}
                    </Chip>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-t border-default-100 px-4 py-3">
              <label className="flex items-start gap-2 text-xs leading-relaxed text-default-600">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-orange-600"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                  disabled={importing}
                />
                <span>
                  I have permission to send promotional messages to the contacts I am importing. Importing a number
                  does not create consent by itself.
                </span>
              </label>

              {importing && (
                <div className="mt-3">
                  <div className="h-1.5 overflow-hidden rounded-full bg-default-200">
                    <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
                  </div>
                  <p className="mt-1 text-[11px] text-default-500">Importing… {progress}%</p>
                </div>
              )}

              {!nativeSupported && review.length > 0 && source === 'device' && (
                <p className="mt-2 flex items-start gap-1.5 text-[11px] text-default-400">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Selected through your browser&apos;s contact picker.
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  color="primary"
                  className="font-medium"
                  isDisabled={importing || !consent || selectedCount === 0}
                  isLoading={importing}
                  onPress={() => void confirmImport()}
                >
                  Import {selectedCount.toLocaleString()} contact{selectedCount === 1 ? '' : 's'}
                </Button>
                <Button variant="light" onPress={resetImport} isDisabled={importing}>
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
