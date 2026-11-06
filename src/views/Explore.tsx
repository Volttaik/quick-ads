'use client';

import { useEffect, useState } from 'react';
import { Search, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Card, CardBody, Input, Modal, ModalBody, ModalContent, ModalFooter, Tab, Tabs } from '@heroui/react';
import { PageHeader, Stars, Thumb } from '@/components/ui';
import { CATEGORIES } from '@/lib/constants';
import type { Ad } from '@/lib/types';
import { naira, useStore } from '@/lib/store';

export default function Explore() {
  const { exploreAds, loadExplore } = useStore();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [open, setOpen] = useState<Ad | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadExplore().catch((error) => toast.error(error instanceof Error ? error.message : 'Could not load ads.')).finally(() => setLoading(false));
  }, [loadExplore]);

  const list = exploreAds
    .filter((ad) => category === 'All' || ad.category === category)
    .filter((ad) => ad.title.toLowerCase().includes(query.toLowerCase()) || ad.description.toLowerCase().includes(query.toLowerCase()));

  const contact = (ad: Ad) => {
    if (ad.whatsapp || ad.contactPhone) {
      const number = (ad.whatsapp || ad.contactPhone).replace(/[^\d]/g, '');
      window.open(`https://wa.me/${number}?text=${encodeURIComponent(`Hi ${ad.advertiserName || ''}, I saw your Quick Ads advertisement for ${ad.title}.`)}`, '_blank', 'noopener,noreferrer');
      return;
    }
    if (ad.websiteUrl) {
      window.open(ad.websiteUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    toast.error('This advertiser has not added a contact method.');
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Explore" title="Trending on WhatsApp" subtitle="Live advertisements from businesses using Quick Ads."
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/cuw6rDVcs4uGwVbLyxnCmg/img_RN2fN5xiWmKLQHsR.jpg" alt="Character with magnifying glass" />} />
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <Input value={query} onValueChange={setQuery} placeholder="Search ads" variant="bordered" startContent={<Search className="h-4 w-4 text-default-400" />} className="md:max-w-xs" isClearable onClear={() => setQuery('')} />
        <Tabs selectedKey={category} onSelectionChange={(key) => setCategory(String(key))} variant="light" size="sm" className="overflow-x-auto">
          {['All', ...CATEGORIES].map((value) => <Tab key={value} title={value} />)}
        </Tabs>
      </div>
      {loading ? <p className="py-20 text-center text-default-500">Loading ads…</p> : list.length === 0 ? <p className="py-20 text-center text-default-500">No ads match that search.</p> : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {list.map((ad) => (
            <Card key={ad.id} isPressable onPress={() => setOpen(ad)} shadow="none" className="border border-default-200 transition-shadow hover:shadow-medium">
              <Thumb ad={ad} className="aspect-square w-full" />
              <CardBody className="gap-0.5 p-3 text-left"><p className="truncate text-sm font-medium">{ad.title}</p><p className="text-sm text-default-500">{naira(ad.price)}</p></CardBody>
            </Card>
          ))}
        </div>
      )}
      <Modal isOpen={!!open} onOpenChange={(isOpen) => !isOpen && setOpen(null)} size="md">
        <ModalContent>{open && <>
          <Thumb ad={open} className="aspect-[4/3]" />
          <ModalBody className="gap-2 pt-5">
            <p className="text-xs text-default-500">{open.category}</p>
            <h3 className="text-xl font-semibold tracking-tight">{open.title}</h3>
            {open.rating > 0 && <div className="flex items-center gap-2"><Stars value={open.rating} /><span className="text-sm text-default-500">{open.rating.toFixed(1)}</span></div>}
            <p className="text-sm text-default-600">{open.description}</p>
            <p className="text-xl font-semibold">{naira(open.price)}</p>
            {open.advertiserName && <p className="text-sm text-default-500">By {open.advertiserName}</p>}
          </ModalBody>
          <ModalFooter><Button fullWidth color="success" className="font-medium text-white" startContent={<MessageCircle className="h-4 w-4" />} onPress={() => contact(open)}>{open.cta || 'Chat on WhatsApp'}</Button></ModalFooter>
        </>}</ModalContent>
      </Modal>
    </div>
  );
}
