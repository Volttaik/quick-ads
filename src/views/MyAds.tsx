'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, Plus, MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, Pagination, Progress, Select, SelectItem, Tab, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow, Tabs } from '@heroui/react';
import { PageHeader, StatusChip, Thumb } from '@/components/ui';
import type { Ad } from '@/lib/types';
import { compact, naira, useStore } from '@/lib/store';

const PER = 6;
const tabs = ['all', 'active', 'pending', 'paused', 'draft', 'ended', 'archived'] as const;

export default function MyAds() {
  const { ads, adAction, deleteAd } = useStore();
  const router = useRouter();
  const [tab, setTab] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState<Ad | null>(null);
  const [busy, setBusy] = useState('');

  const list = useMemo(() => {
    const filtered = ads.filter((ad) => (tab === 'all' || ad.status === tab) && ad.title.toLowerCase().includes(query.toLowerCase()));
    const compare: Record<string, (a: Ad, b: Ad) => number> = { newest: (a, b) => b.createdAt.localeCompare(a.createdAt), views: (a, b) => b.views - a.views, spend: (a, b) => b.spent - a.spent };
    return [...filtered].sort(compare[sort]);
  }, [ads, tab, query, sort]);
  const pages = Math.max(1, Math.ceil(list.length / PER));
  const shown = list.slice((page - 1) * PER, page * PER);

  const act = async (ad: Ad, key: string) => {
    if (key === 'edit') return router.push(`/app/ads/${ad.id}/edit`);
    if (key === 'view') return router.push(`/app/ads/${ad.id}`);
    if (key === 'delete') return setDeleting(ad);
    setBusy(ad.id);
    try {
      const action = key as 'pause' | 'resume' | 'archive';
      await adAction(ad.id, action);
      toast.success(action === 'archive' ? 'Ad archived' : `Ad ${action === 'pause' ? 'paused' : 'resumed'}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the ad.');
    } finally {
      setBusy('');
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(deleting.id);
    try {
      await deleteAd(deleting.id);
      toast.success('Ad deleted or archived where distribution history exists.');
      setDeleting(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete the ad.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="My ads" title="Manage your ads" subtitle={`${ads.length} ads · ${ads.filter((ad) => ad.status === 'active').length} running now`}
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/3mHjbPu4SNAhZ3m5uJnYh1/img_VkMnY2Jeu_uD07py.jpg" alt="Character giving thumbs up" />}
        actions={<Button as={Link} href="/app/create" color="primary" size="sm" startContent={<Plus className="h-4 w-4" />} className="font-medium">New ad</Button>} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs selectedKey={tab} onSelectionChange={(key) => { setTab(String(key)); setPage(1); }} size="sm" className="overflow-x-auto">
          {tabs.map((value) => <Tab key={value} title={value[0].toUpperCase() + value.slice(1)} />)}
        </Tabs>
        <div className="flex gap-2">
          <Input size="sm" variant="bordered" placeholder="Search ads" value={query} onValueChange={(value) => { setQuery(value); setPage(1); }} startContent={<Search className="h-4 w-4 text-default-400" />} className="w-56" />
          <Select size="sm" variant="bordered" aria-label="Sort" selectedKeys={[sort]} onChange={(event) => event.target.value && setSort(event.target.value)} className="w-36">
            <SelectItem key="newest">Newest</SelectItem><SelectItem key="views">Most views</SelectItem><SelectItem key="spend">Most spent</SelectItem>
          </Select>
        </div>
      </div>
      <Table aria-label="Ads" removeWrapper={false} shadow="none" classNames={{ wrapper: 'border border-default-200 p-0', th: 'bg-default-50 first:pl-5', td: 'first:pl-5 py-3' }}
        bottomContent={pages > 1 ? <div className="flex justify-center pb-3"><Pagination size="sm" page={page} total={pages} onChange={setPage} color="primary" /></div> : null}>
        <TableHeader>
          <TableColumn>AD</TableColumn><TableColumn className="hidden md:table-cell">DISTRIBUTION</TableColumn><TableColumn className="hidden md:table-cell">BUDGET</TableColumn><TableColumn>STATUS</TableColumn><TableColumn align="end"> </TableColumn>
        </TableHeader>
        <TableBody emptyContent="No ads here yet.">
          {shown.map((ad) => (
            <TableRow key={ad.id} className="cursor-pointer hover:bg-default-50" onClick={() => router.push(`/app/ads/${ad.id}`)}>
              <TableCell><div className="flex items-center gap-3"><Thumb ad={ad} className="h-11 w-11 shrink-0 rounded-medium" /><div className="min-w-0"><p className="truncate font-medium">{ad.title}</p><p className="text-xs text-default-500">{ad.category} · {naira(ad.price)}</p></div></div></TableCell>
              <TableCell className="hidden md:table-cell"><span className="text-sm">{ad.groups} groups</span></TableCell>
              <TableCell className="hidden md:table-cell"><div className="w-32"><p className="mb-1 text-xs text-default-500">{naira(ad.spent)} / {naira(ad.budget)}</p><Progress size="sm" aria-label="Spend" value={ad.budget > 0 ? Math.min(100, (ad.spent / ad.budget) * 100) : 0} color="primary" /></div></TableCell>
              <TableCell><StatusChip status={ad.status} /></TableCell>
              <TableCell>
                <div onClick={(event) => event.stopPropagation()} className="flex justify-end">
                  <Dropdown placement="bottom-end"><DropdownTrigger><Button isIconOnly size="sm" variant="light" aria-label="Actions" isLoading={busy === ad.id}><MoreHorizontal className="h-4 w-4" /></Button></DropdownTrigger>
                    <DropdownMenu aria-label="Ad actions" onAction={(key) => void act(ad, String(key))}>
                      <DropdownItem key="view">View details</DropdownItem><DropdownItem key="edit" isDisabled={ad.status === 'archived'}>Edit</DropdownItem>
                      {ad.status === 'active' ? <DropdownItem key="pause">Pause</DropdownItem> : <DropdownItem key="pause" isDisabled>Pause</DropdownItem>}
                      {ad.status === 'paused' ? <DropdownItem key="resume">Resume</DropdownItem> : <DropdownItem key="resume" isDisabled>Resume</DropdownItem>}
                      <DropdownItem key="archive">Archive</DropdownItem>
                      <DropdownItem key="delete" color="danger" className="text-danger">Delete</DropdownItem>
                    </DropdownMenu>
                  </Dropdown>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Modal isOpen={!!deleting} onOpenChange={(open) => !open && setDeleting(null)} size="sm">
        <ModalContent>{(close) => <>
          <ModalHeader>Delete this ad?</ModalHeader>
          <ModalBody><p className="text-sm text-default-500">“{deleting?.title}” will stop being shared. Ads with distribution history are archived so campaign records remain accurate.</p></ModalBody>
          <ModalFooter><Button variant="light" onPress={close}>Cancel</Button><Button color="danger" isLoading={busy === deleting?.id} onPress={() => void confirmDelete()}>Delete</Button></ModalFooter>
        </>}</ModalContent>
      </Modal>
    </div>
  );
}
