'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Edit2, Send, Trash2, CheckCircle2, AlertTriangle, Eye, Inbox } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from '@heroui/react';
import { PageHeader, Panel, StatCard, StatusChip, Thumb, DistributionStats } from '@/components/ui';
import { compact, useStore } from '@/lib/store';

export default function AdDetail() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const router = useRouter();
  const { ads, adAction, deleteAd, loading, adsLoaded, loadError, refresh } = useStore();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const ad = ads.find((item) => item.id === id);

  // A failed list request must read as an error with a retry — not as a
  // missing advertisement — otherwise a network blip looks like data loss.
  if (!ad && loadError) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-20 text-center">
        <AlertTriangle className="h-8 w-8 text-danger-500" />
        <p className="text-sm text-default-500">{loadError}</p>
        <div className="flex gap-2">
          <Button color="primary" size="sm" isLoading={retrying} onPress={() => { setRetrying(true); void refresh().finally(() => setRetrying(false)); }}>Try again</Button>
          <Button as="a" href="/app/ads" size="sm" variant="bordered" className="bg-background">Back to ads</Button>
        </div>
      </div>
    );
  }
  if (!ad && (!adsLoaded || loading)) return <div className="py-20 text-center text-sm text-default-500">Loading advertisement…</div>;
  if (!ad) return <div className="py-20 text-center"><p className="text-default-500">Ad not found.</p><Button as="a" href="/app/ads" className="mt-4">Back to ads</Button></div>;

  const submit = async () => {
    setBusy(true);
    try {
      await adAction(ad.id, 'submit');
      toast.success('Advertisement submitted. Quick Ads will handle distribution.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not submit the advertisement.');
    } finally {
      setBusy(false);
    }
  };

  const archive = async () => {
    setBusy(true);
    try {
      await adAction(ad.id, 'archive');
      toast.success('Advertisement archived');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not archive the advertisement.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await deleteAd(ad.id);
      toast.success('Advertisement deleted');
      router.push('/app/ads');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete the advertisement.');
    } finally {
      setBusy(false);
    }
  };

  const isDraft = ad.submissionStatus === 'draft';
  const canEdit = isDraft || ad.submissionStatus === 'pending';
  const canArchive = isDraft || ad.submissionStatus === 'pending' || ad.submissionStatus === 'failed';
  const canDelete = ad.submissionStatus !== 'processing' && ad.submissionStatus !== 'published';
  const failed = Number(ad.distribution.failed) || 0;

  return (
    <div className="flex flex-col gap-6">
      <Button variant="light" size="sm" className="w-fit px-2 text-default-500" startContent={<ArrowLeft className="h-4 w-4" />} onPress={() => router.push('/app/ads')}>My advertisements</Button>
      <PageHeader title={ad.title} subtitle={ad.message} />
      <div className="grid gap-6 md:grid-cols-[280px_1fr]">
        <div className="aspect-square rounded-large border border-default-200 bg-default-100">
          {ad.mediaUrl ? <img src={ad.mediaUrl} alt={ad.title} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-default-300"><Thumb ad={ad} className="h-full w-full" fit="contain" /></div>}
        </div>
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <StatusChip status={ad.submissionStatus} />
            {isDraft && (
              <Button size="sm" variant="bordered" startContent={<Send className="h-4 w-4" />} onPress={() => void submit()}>Submit advertisement</Button>
            )}
            {canArchive && !isDraft && (
              <Button size="sm" variant="light" onPress={() => void archive()}>Archive</Button>
            )}
          </div>
          <div className="flex flex-col gap-2 text-sm text-default-600">
            <p className="font-medium">Contact phone</p>
            <p className="font-semibold">{ad.contactPhone || 'Not set'}</p>
          </div>
          {ad.websiteUrl && <a href={ad.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline">{ad.websiteUrl}</a>}
          {ad.instagramUrl && <a href={`https://${ad.instagramUrl}`} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline">instagram.com/{ad.instagramUrl.replace(/^https?:\/\//, '')}</a>}
          {ad.facebookUrl && <a href={`https://${ad.facebookUrl}`} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline">facebook.com/{ad.facebookUrl.replace(/^https?:\/\//, '')}</a>}
          {ad.otherSocialUrl && <a href={ad.otherSocialUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline">{ad.otherSocialUrl}</a>}
          <p className="text-xs text-default-400">
            Created {new Date(ad.createdAt).toLocaleDateString()}
            {ad.submittedAt ? ` · submitted ${new Date(ad.submittedAt).toLocaleDateString()}` : ''}
            {ad.processingStartedAt ? ` · processing started ${new Date(ad.processingStartedAt).toLocaleDateString()}` : ''}
            {ad.completedAt ? ` · completed ${new Date(ad.completedAt).toLocaleDateString()}` : ''}
          </p>
          {ad.submissionError && <p className="rounded-medium border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700">{ad.submissionError}</p>}
          <div className="flex flex-wrap gap-2">
            {canEdit && <Button as="a" href={`/app/ads/${ad.id}/edit`} color="primary" size="sm" startContent={<Edit2 className="h-4 w-4" />} className="font-medium">Edit</Button>}
            <Button variant="light" size="sm" isLoading={busy} startContent={<Trash2 className="h-4 w-4" />} onPress={() => setConfirm(true)} isDisabled={!canDelete}>Delete</Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={<Inbox className="h-4 w-4" />} label="Messages sent" value={compact(ad.sentCount)} />
        <StatCard icon={<CheckCircle2 className="h-4 w-4" />} label="Confirmed deliveries" value={compact(ad.deliveredCount)} />
        <StatCard icon={<Eye className="h-4 w-4" />} label="Read receipts" value={compact(ad.readCount)} />
        <StatCard icon={<AlertTriangle className="h-4 w-4" />} label="Failed" value={compact(failed)} />
      </div>

      <Panel title="Distribution">
        <p className="text-sm text-default-500">Quick Ads bot uses the centrally connected WhatsApp account to distribute this advertisement. You do not select recipients, groups or campaigns.</p>
        <DistributionStats summary={ad.distribution} />
      </Panel>

      <Modal isOpen={confirm} onOpenChange={setConfirm} size="sm">
        <ModalContent>{(close) => <>
          <ModalHeader>Delete this advertisement?</ModalHeader><ModalBody><p className="text-sm text-default-500">This removes the advertisement and its submission record. This cannot be undone.</p></ModalBody>
          <ModalFooter><Button variant="light" onPress={close}>Cancel</Button><Button color="danger" isLoading={busy} onPress={() => void remove()}>Delete</Button></ModalFooter>
        </>}</ModalContent>
      </Modal>
    </div>
  );
}
