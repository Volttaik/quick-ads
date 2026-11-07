'use client';

import { useEffect, useState } from 'react';
import { Search, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Card, CardBody, Input, Modal, ModalBody, ModalContent, ModalFooter } from '@heroui/react';
import { PageHeader, StatusChip, Thumb } from '@/components/ui';
import type { Ad } from '@/lib/types';
import { compact, useStore } from '@/lib/store';

export default function Explore() {
  const { exploreAds, loadExplore } = useStore();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Ad | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadExplore().catch((error) => toast.error(error instanceof Error ? error.message : 'Could not load ads.')).finally(() => setLoading(false));
  }, [loadExplore]);

  const list = exploreAds.filter(
    (ad) =>
      ad.title.toLowerCase().includes(query.toLowerCase()) ||
      ad.message.toLowerCase().includes(query.toLowerCase()),
  );

  const contactNumber = (ad: Ad) => (ad.contactPhone || '').replace(/[^\d+]/g, '');

  const contact = (ad: Ad) => {
    if (ad.contactPhone) {
      const number = contactNumber(ad).replace(/[^\d]/g, '');
      window.open(`https://wa.me/${number}?text=${encodeURIComponent(`Hi, I saw your Quick Ads advertisement for ${ad.title}.`)}`, '_blank', 'noopener,noreferrer');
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
      </div>
      {loading ? <p className="py-20 text-center text-default-500">Loading ads…</p> : list.length === 0 ? <p className="py-20 text-center text-default-500">No ads match that search.</p> : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {list.map((ad) => (
            <Card key={ad.id} isPressable onPress={() => setOpen(ad)} shadow="none" className="flex h-full flex-col border border-default-200 text-left transition-shadow hover:shadow-medium">
              <Thumb ad={ad} fit="contain" className="aspect-[4/3] w-full shrink-0" />
              <CardBody className="flex flex-1 flex-col gap-2 p-4 text-left">
                <div className="flex items-center justify-between gap-2">
                  <p className="line-clamp-2 text-sm font-semibold leading-snug">{ad.title}</p>
                  <StatusChip status={ad.submissionStatus} />
                </div>
                <p className="line-clamp-3 text-xs text-default-500">{ad.message || 'No message provided.'}</p>
                <div className="mt-auto flex items-end justify-between gap-2 border-t border-default-100 pt-2 text-xs text-default-500">
                  {contactNumber(ad) && (
                    <p className="mt-0.5 flex items-center gap-1 truncate"><MessageCircle className="h-3 w-3 shrink-0" />{contactNumber(ad)}</p>
                  )}
                  <span className="shrink-0">{compact(ad.reachedCount)} reached</span>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
      <Modal isOpen={!!open} onOpenChange={(isOpen) => !isOpen && setOpen(null)} size="md">
        <ModalContent>{open && <>
          <Thumb ad={open} className="aspect-[4/3]" />
          <ModalBody className="gap-2 pt-5">
            <h3 className="text-xl font-semibold tracking-tight">{open.title}</h3>
            <p className="text-sm text-default-600">{open.message}</p>
            {contactNumber(open) && (
              <p className="flex items-center gap-1 text-sm text-default-500"><MessageCircle className="h-4 w-4" />{contactNumber(open)}</p>
            )}
            {open.websiteUrl && <a href={open.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline">{open.websiteUrl}</a>}
          </ModalBody>
          <ModalFooter><Button fullWidth color="success" className="font-medium text-white" startContent={<MessageCircle className="h-4 w-4" />} onPress={() => contact(open)}>Chat on WhatsApp</Button></ModalFooter>
        </>}</ModalContent>
      </Modal>
    </div>
  );
}
