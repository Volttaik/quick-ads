'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Search, Plus, MoreHorizontal, Megaphone, BarChart3 } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, Pagination, Select, SelectItem, Tab, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow, Tabs } from '@heroui/react';
import { FadeIn, PageHeader, StatusChip, Thumb } from '@/components/ui';
import { formatMessages } from '@/lib/packages';
import { CampaignReport } from '@/components/CampaignReport';
import { useStore } from '@/lib/store';
import type { Ad } from '@/lib/types';

const PER = 6;
const TABS = ['all', 'awaiting_payment', 'pending', 'processing', 'published', 'paused', 'failed', 'cancelled'];
const tabLabel = (value: string) =>
  value === 'all' ? 'All' : value === 'awaiting_payment' ? 'Awaiting payment' : value[0].toUpperCase() + value.slice(1);

const submittedLabel = (ad: Ad) =>
  ad.submittedAt
    ? new Date(ad.submittedAt).toLocaleDateString()
    : ad.paymentStatus === 'successful'
      ? 'Queued'
      : ad.package
        ? 'Awaiting payment'
        : 'Draft';

export default function MyAds() {
  const { ads, adAction, deleteAd, loading, adsLoaded, loadError, refresh } = useStore();
  const router = useRouter();
  const [tab, setTab] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState<Ad | null>(null);
  const [busy, setBusy] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  // Always read the current list when this page is opened. The shared store
  // may hold data from an earlier visit (or a request made before this page
  // updated a submission); refresh() deduplicates in-flight requests and can
  // never leave the page stuck in a loading state.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const retry = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  };

  const list = useMemo(() => {
    const search = query.trim().toLowerCase();
    const filtered = ads.filter((ad) => {
      const matchesTab =
        tab === 'all' || (tab === 'paused' ? ad.paused : ad.submissionStatus === tab);
      return matchesTab && (!search || (ad.title || '').toLowerCase().includes(search));
    });
    const compare: Record<string, (a: Ad, b: Ad) => number> = {
      newest: (a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''),
      oldest: (a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''),
    };
    return [...filtered].sort(compare[sort] || compare.newest);
  }, [ads, tab, query, sort]);
  const pages = Math.max(1, Math.ceil(list.length / PER));
  // Deleting the last row on the final page must not leave an empty table.
  const currentPage = Math.min(page, pages);
  const shown = list.slice((currentPage - 1) * PER, currentPage * PER);
  const expandedAds = list.filter((ad) => expanded.has(ad.id));
  const initialLoading = !adsLoaded && loading;

  const toggleExpanded = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const closeExpanded = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  };

  const act = async (ad: Ad, key: string) => {
    if (key === 'edit') return router.push(`/app/ads/${ad.id}/edit`);
    if (key === 'view') return router.push(`/app/ads/${ad.id}`);
    if (key === 'delete') return setDeleting(ad);
    if (key === 'pause' || key === 'resume') {
      setBusy(ad.id);
      try {
        await adAction(ad.id, key);
        toast.success(key === 'pause' ? 'Advertisement paused' : 'Advertisement resumed');
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Could not update the ad.');
      } finally {
        setBusy('');
      }
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(deleting.id);
    try {
      await deleteAd(deleting.id);
      toast.success('Advertisement deleted');
      setDeleting(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete the ad.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="My ads" title="Your submissions" subtitle={`${ads.length} campaign${ads.length === 1 ? '' : 's'} · choose a package and pay once per advertisement`}
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/3mHjbPu4SNAhZ3m5uJnYh1/img_VkMnY2Jeu_uD07py.jpg" alt="Character giving thumbs up" />}
        actions={<Button as={Link} href="/app/create" color="primary" size="sm" startContent={<Plus className="h-4 w-4" />} className="font-medium">New advertisement</Button>} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs selectedKey={tab} onSelectionChange={(key) => { setTab(String(key)); setPage(1); }} size="sm" className="no-scrollbar max-w-full overflow-x-auto">
          {TABS.map((value) => <Tab key={value} title={tabLabel(value)} />)}
        </Tabs>
        <div className="flex flex-wrap gap-2">
          <Input size="sm" variant="bordered" placeholder="Search advertisements" value={query} onValueChange={(value) => { setQuery(value); setPage(1); }} startContent={<Search className="h-4 w-4 text-default-400" />} className="w-full sm:w-56" />
          <Select size="sm" variant="bordered" aria-label="Sort advertisements" disallowEmptySelection selectedKeys={[sort]} onSelectionChange={(keys) => { const next = Array.from(keys)[0]; if (next) setSort(String(next)); setPage(1); }} className="w-36">
            <SelectItem key="newest">Newest</SelectItem>
            <SelectItem key="oldest">Oldest</SelectItem>
          </Select>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-large border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <p className="flex-1">{loadError}</p>
          <Button size="sm" variant="bordered" className="border-danger-200 bg-background font-medium" isLoading={refreshing} onPress={() => void retry()}>Retry</Button>
        </div>
      )}

      {initialLoading ? (
        <div className="grid place-items-center rounded-large border border-default-200 py-16 text-sm text-default-500" aria-busy="true" aria-live="polite">
          Loading your advertisements…
        </div>
      ) : !loadError && ads.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-large border border-dashed border-default-300 bg-background px-6 py-16 text-center shadow-sm">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-orange-50 text-primary"><Megaphone className="h-5 w-5" /></span>
          <div>
            <h2 className="text-lg font-semibold tracking-tight">No advertisements yet</h2>
            <p className="mt-1 text-sm text-default-500">Create an advertisement, choose a package and pay once. Quick Ads then distributes it through telecom services to eligible recipients across Nigeria.</p>
          </div>
          <Button as={Link} href="/app/create" color="primary" size="sm" className="font-medium" startContent={<Plus className="h-4 w-4" />}>New advertisement</Button>
        </div>
      ) : (
        <FadeIn>
        <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 md:hidden">
          {shown.map((ad) => (
            <div
              key={ad.id}
              role="button"
              tabIndex={0}
              onClick={() => router.push(`/app/ads/${ad.id}`)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  router.push(`/app/ads/${ad.id}`);
                }
              }}
              className="rounded-large border border-default-200 bg-background p-4 shadow-sm transition-colors hover:bg-default-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <div className="flex items-start gap-3">
                <Thumb ad={ad} className="h-11 w-11 shrink-0 rounded-medium" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{ad.title}</p>
                  <p className="line-clamp-2 text-xs text-default-500">{ad.message}</p>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <StatusChip status={ad.submissionStatus} paused={ad.paused} />
                <div onClick={(event) => event.stopPropagation()} className="flex shrink-0 items-center gap-1">
                  <Button
                    isIconOnly
                    size="sm"
                    variant={expanded.has(ad.id) ? 'flat' : 'light'}
                    color={expanded.has(ad.id) ? 'primary' : 'default'}
                    aria-label={expanded.has(ad.id) ? 'Hide campaign report' : 'View campaign report'}
                    onPress={() => toggleExpanded(ad.id)}
                  >
                    <BarChart3 className="h-4 w-4" />
                  </Button>
                  <Dropdown placement="bottom-end"><DropdownTrigger><Button isIconOnly size="sm" variant="light" aria-label="Actions" isLoading={busy === ad.id}><MoreHorizontal className="h-4 w-4" /></Button></DropdownTrigger>
                    <DropdownMenu aria-label="Advertisement actions" onAction={(key) => void act(ad, String(key))}>
                      <DropdownItem key="view">View details</DropdownItem>
                      <DropdownItem key="edit" isDisabled={ad.submissionStatus === 'cancelled'}>Edit</DropdownItem>
                      {ad.paused ? (
                        <DropdownItem key="resume" isDisabled={ad.submissionStatus === 'cancelled'}>Resume</DropdownItem>
                      ) : (
                        <DropdownItem key="pause" isDisabled={!['pending', 'processing', 'published'].includes(ad.submissionStatus)}>Pause</DropdownItem>
                      )}
                      <DropdownItem key="delete" color="danger" className="text-danger" isDisabled={ad.submissionStatus === 'cancelled'}>Delete</DropdownItem>
                    </DropdownMenu>
                  </Dropdown>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-default-500">
                <span>{submittedLabel(ad)}</span>
                {ad.package && <span>{ad.package.name} · {formatMessages(ad.package.targetReach)} messages</span>}
              </div>
              {ad.campaign && ad.campaign.targetReach > 0 && (
                <div className="mt-3 flex flex-col gap-1.5">
                  <span className="h-1.5 w-full overflow-hidden rounded-full bg-default-100">
                    <span className="block h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.max(2, Math.min(100, ad.campaign.progress))}%` }} />
                  </span>
                  <span className="text-[11px] text-default-500">
                    {formatMessages(ad.campaign.uniqueReached)} / {formatMessages(ad.campaign.targetReach)} recipients · {ad.sentToday} today
                  </span>
                </div>
              )}
            </div>
          ))}
        </div>
        {pages > 1 && <div className="flex justify-center md:hidden"><Pagination size="sm" page={currentPage} total={pages} onChange={setPage} color="primary" /></div>}
        <div className="hidden md:block">
        <Table aria-label="Advertisements" removeWrapper={false} shadow="sm" classNames={{ wrapper: 'border border-default-200 p-0', th: 'bg-default-50 first:pl-5', td: 'first:pl-5 py-3' }}
          bottomContent={pages > 1 ? <div className="flex justify-center pb-3"><Pagination size="sm" page={currentPage} total={pages} onChange={setPage} color="primary" /></div> : null}>
          <TableHeader>
            <TableColumn>ADVERTISEMENT</TableColumn><TableColumn className="hidden md:table-cell">SUBMITTED</TableColumn><TableColumn className="hidden md:table-cell">DISTRIBUTION</TableColumn><TableColumn>STATUS</TableColumn><TableColumn align="end"> </TableColumn>
          </TableHeader>
          <TableBody emptyContent={loadError ? 'Your advertisements could not be loaded. Use Retry above.' : 'No advertisements match this filter.'}>
            {shown.map((ad) => (
              <TableRow key={ad.id} className="cursor-pointer hover:bg-default-50" onClick={() => router.push(`/app/ads/${ad.id}`)}>
                  <TableCell><div className="flex items-center gap-3"><Thumb ad={ad} className="h-11 w-11 shrink-0 rounded-medium" /><div className="min-w-0"><p className="truncate font-medium">{ad.title}</p><p className="truncate text-xs text-default-500">{ad.message}</p></div></div></TableCell>
                  <TableCell className="hidden text-sm text-default-500 md:table-cell">{submittedLabel(ad)}</TableCell>
                  <TableCell className="hidden text-sm text-default-500 md:table-cell">
                    {ad.campaign && ad.campaign.targetReach > 0 ? (
                      <div className="flex max-w-[210px] flex-col gap-1">
                        <span className="truncate text-xs font-medium text-foreground">{ad.package?.name || 'Campaign'}</span>
                        <span className="h-1.5 w-36 overflow-hidden rounded-full bg-default-100">
                          <span className="block h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.max(2, Math.min(100, ad.campaign.progress))}%` }} />
                        </span>
                        <span className="text-[11px]">
                          {formatMessages(ad.campaign.uniqueReached)} / {formatMessages(ad.campaign.targetReach)} recipients · {ad.sentToday} today
                        </span>
                      </div>
                    ) : ad.package ? (
                      `${ad.package.name} · ${ad.sentCount} sent`
                    ) : ad.sentCount ? (
                      `${ad.sentCount} sent`
                    ) : (
                      'No distribution yet'
                    )}
                  </TableCell>
                  <TableCell><StatusChip status={ad.submissionStatus} paused={ad.paused} /></TableCell>
                  <TableCell>
                    <div onClick={(event) => event.stopPropagation()} className="flex items-center justify-end gap-1">
                      <Button
                        isIconOnly
                        size="sm"
                        variant={expanded.has(ad.id) ? 'flat' : 'light'}
                        color={expanded.has(ad.id) ? 'primary' : 'default'}
                        aria-label={expanded.has(ad.id) ? 'Hide campaign report' : 'View campaign report'}
                        onPress={() => toggleExpanded(ad.id)}
                      >
                        <BarChart3 className="h-4 w-4" />
                      </Button>
                      <Dropdown placement="bottom-end"><DropdownTrigger><Button isIconOnly size="sm" variant="light" aria-label="Actions" isLoading={busy === ad.id}><MoreHorizontal className="h-4 w-4" /></Button></DropdownTrigger>
                        <DropdownMenu aria-label="Advertisement actions" onAction={(key) => void act(ad, String(key))}>
                          <DropdownItem key="view">View details</DropdownItem>
                          <DropdownItem key="edit" isDisabled={ad.submissionStatus === 'cancelled'}>Edit</DropdownItem>
                          {ad.paused ? (
                            <DropdownItem key="resume" isDisabled={ad.submissionStatus === 'cancelled'}>Resume</DropdownItem>
                          ) : (
                            <DropdownItem key="pause" isDisabled={!['pending', 'processing', 'published'].includes(ad.submissionStatus)}>Pause</DropdownItem>
                          )}
                          <DropdownItem key="delete" color="danger" className="text-danger" isDisabled={ad.submissionStatus === 'cancelled'}>Delete</DropdownItem>
                        </DropdownMenu>
                      </Dropdown>
                    </div>
                  </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
        {expandedAds.map((ad) => (
          <div key={ad.id} className="rounded-large border border-default-200 bg-background p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">{ad.title} — campaign report</p>
              <Button size="sm" variant="light" onPress={() => closeExpanded(ad.id)}>Close</Button>
            </div>
            <CampaignReport ad={ad} embedded />
          </div>
        ))}
        </div>
        </FadeIn>
      )}

      <Modal isOpen={!!deleting} onOpenChange={(open) => !open && setDeleting(null)} size="sm">
        <ModalContent>{(close) => <>
          <ModalHeader>Delete this advertisement?</ModalHeader>
          <ModalBody><p className="text-sm text-default-500">&ldquo;{deleting?.title}&rdquo; will stop immediately and be removed from your advertisements. Payment history and delivery records are kept. This cannot be undone.</p></ModalBody>
          <ModalFooter><Button variant="light" onPress={close}>Cancel</Button><Button color="danger" isLoading={busy === deleting?.id} onPress={() => void confirmDelete()}>Delete</Button></ModalFooter>
        </>}</ModalContent>
      </Modal>
    </div>
  );
}
