'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Edit2, Trash2, CheckCircle2, AlertTriangle, Eye, Inbox, CreditCard, Users, Target } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Chip, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from '@heroui/react';
import { PageHeader, Panel, StatCard, StatusChip, Thumb } from '@/components/ui';
import { CampaignReport } from '@/components/CampaignReport';
import { compact, useStore } from '@/lib/store';
import { PACKAGES, formatMessages, formatNaira, normalizePackageCode, type PackageCode } from '@/lib/packages';
import { PackageSelector } from '@/components/PackageSelector';
import type { PaymentStatus } from '@/lib/types';

const paymentLabels: Record<PaymentStatus, string> = {
  pending: 'Awaiting payment',
  successful: 'Payment successful',
  failed: 'Payment failed',
  abandoned: 'Payment abandoned',
};

const paymentColors: Record<PaymentStatus, 'success' | 'warning' | 'danger' | 'default'> = {
  pending: 'warning',
  successful: 'success',
  failed: 'danger',
  abandoned: 'default',
};

export default function AdDetail() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const router = useRouter();
  const { ads, adAction, deleteAd, startPayment, loading, adsLoaded, loadError, refresh } = useStore();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [packageOpen, setPackageOpen] = useState(false);
  const [packageChoice, setPackageChoice] = useState<PackageCode>(PACKAGES[0].code);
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

  const pay = async (code?: PackageCode) => {
    const selected = code || normalizePackageCode(ad.package?.code) || undefined;
    if (!selected) {
      setPackageOpen(true);
      return;
    }
    setBusy(true);
    try {
      const payment = await startPayment(ad.id, selected);
      window.location.assign(payment.authorizationUrl);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not start the payment.');
      setBusy(false);
    }
  };

  const togglePause = async () => {
    setBusy(true);
    try {
      await adAction(ad.id, ad.paused ? 'resume' : 'pause');
      toast.success(ad.paused ? 'Advertisement resumed' : 'Advertisement paused');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the advertisement.');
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
  const awaitingPayment = ad.submissionStatus === 'awaiting_payment';
  const legacyCampaign = !ad.package && ad.paymentStatus === null && !isDraft && !awaitingPayment;
  const unpaid = ad.paymentStatus !== 'successful' && !legacyCampaign;
  // Active and paused advertisements keep the same editing workflow; the
  // SMS worker picks the corrected details up on the next batch.
  const canEdit = ad.submissionStatus !== 'cancelled';
  const canPause =
    ['pending', 'processing', 'published'].includes(ad.submissionStatus) && !ad.paused;
  const canResume = ad.paused && ad.submissionStatus !== 'cancelled';
  // Deleting stops future delivery and hides the advertisement. Payment and
  // delivery records are preserved by the server.
  const canDelete = ad.submissionStatus !== 'cancelled';
  const failed = Number(ad.distribution.failed) || 0;
  const uniqueReached = Number(ad.distribution.uniqueReached ?? ad.reachedCount) || 0;
  // A complimentary placement is a completed campaign, not a Paystack payment.
  // Keep its payment wording truthful instead of showing "Payment successful".
  const isComplimentary = Boolean(ad.compensationApplied || (ad.package && ad.package.price === 0));

  return (
    <div className="flex flex-col gap-6">
      <Button variant="light" size="sm" className="w-fit px-2 text-default-500" startContent={<ArrowLeft className="h-4 w-4" />} onPress={() => router.push('/app/ads')}>My advertisements</Button>
      <PageHeader title={ad.title} subtitle={ad.message} />
      <div className="grid gap-6 md:grid-cols-[280px_1fr]">
        <div className="flex flex-col gap-2">
          <div className="aspect-square overflow-hidden rounded-large border border-default-200 bg-default-100">
            {ad.mediaUrl ? (
              ad.mediaType === 'video' ? (
                <video src={ad.mediaUrl} controls playsInline preload="metadata" className="h-full w-full object-cover" />
              ) : (
                <img src={ad.mediaUrl} alt={ad.title} className="h-full w-full object-cover" />
              )
            ) : (
              <div className="flex h-full items-center justify-center text-default-300"><Thumb ad={ad} className="h-full w-full" fit="contain" /></div>
            )}
          </div>
          {ad.media.length > 1 && (
            <div className="no-scrollbar flex gap-2 overflow-x-auto">
              {ad.media.map((item) => (
                <a key={item.id} href={item.url} target="_blank" rel="noopener noreferrer" className="relative h-14 w-16 shrink-0 overflow-hidden rounded-medium border border-default-200 bg-default-100">
                  {item.kind === 'video' ? (
                    <video src={item.url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                  ) : (
                    <img src={item.url} alt="" className="h-full w-full object-cover" />
                  )}
                </a>
              ))}
            </div>
          )}
          {ad.media.length > 0 && (
            <p className="text-xs text-default-400">{ad.media.length} media file{ad.media.length === 1 ? '' : 's'} on the public page</p>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <StatusChip status={ad.submissionStatus} paused={ad.paused} />
            {isDraft && (
              <Button size="sm" variant="bordered" startContent={<CreditCard className="h-4 w-4" />} onPress={() => setPackageOpen(true)}>Choose package &amp; pay</Button>
            )}
            {awaitingPayment && (
              <Button size="sm" color="primary" className="font-medium" isLoading={busy} startContent={<CreditCard className="h-4 w-4" />} onPress={() => void pay()}>
                {ad.paymentStatus === 'failed' || ad.paymentStatus === 'abandoned' ? 'Retry payment' : 'Complete payment'}
              </Button>
            )}
            {canPause && (
              <Button size="sm" variant="bordered" className="bg-background" isLoading={busy} onPress={() => void togglePause()}>Pause</Button>
            )}
            {canResume && (
              <Button size="sm" variant="bordered" className="bg-background" isLoading={busy} onPress={() => void togglePause()}>Resume</Button>
            )}
          </div>
          <div className="flex flex-col gap-2 text-sm text-default-600">
            <p className="font-medium">Contact phone</p>
            <p className="font-semibold">{ad.contactPhone || 'Not set'}</p>
          </div>
          {ad.websiteUrl && <a href={ad.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline">{ad.websiteUrl}</a>}
          {ad.instagramUrl && <a href={`https://${ad.instagramUrl}`} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline">instagram.com/{ad.instagramUrl.replace(/^https?:\/\//, '')}</a>}
          {ad.facebookUrl && <a href={`https://${ad.facebookUrl}`} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline">facebook.com/{ad.facebookUrl.replace(/^https?:\/\//, '')}</a>}
          {ad.otherSocialUrl && <a href={ad.otherSocialUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline">{ad.otherSocialUrl}</a>}            {ad.publicUrl && ad.submissionStatus !== 'draft' && ad.submissionStatus !== 'awaiting_payment' && (
              <a href={ad.publicUrl} target="_blank" rel="noopener noreferrer" className="w-fit text-sm text-primary underline">
                Open public advertisement page
              </a>
            )}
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

      <Panel title="Campaign & payment">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-default-500">Package</p>
            <p className="mt-1 font-semibold">{ad.package?.name || 'Not selected'}</p>
            <p className="text-xs text-default-500">
              {ad.package
                ? `${formatMessages(ad.package.targetReach)} messages · ${ad.package.durationDays}-day distribution`
                : 'No package selected'}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-default-500">Amount</p>
            <p className="mt-1 font-semibold">
              {isComplimentary
                ? 'Complimentary'
                : ad.package
                  ? formatNaira(ad.package.price)
                  : 'No charge'}
            </p>
            <p className="text-xs text-default-500">
              {isComplimentary ? 'No payment required' : ad.package ? 'One-time payment' : 'Legacy campaign'}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-default-500">Payment</p>
            <div className="mt-1.5">
              {isComplimentary ? (
                <Chip size="sm" variant="flat" color="success">
                  Complimentary placement
                </Chip>
              ) : ad.paymentStatus ? (
                <Chip size="sm" variant="flat" color={paymentColors[ad.paymentStatus]} className="capitalize">
                  {paymentLabels[ad.paymentStatus]}
                </Chip>
              ) : (
                <span className="text-sm text-default-500">Legacy campaign — no payment record</span>
              )}
            </div>
            {isComplimentary ? (
              <p className="mt-1 text-xs text-default-500">No card charged</p>
            ) : (
              ad.paidAt && <p className="mt-1 text-xs text-default-500">Verified {new Date(ad.paidAt).toLocaleDateString()}</p>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-default-500">Reference</p>
            <p className="mt-1 max-w-full truncate font-mono text-xs" title={ad.paymentReference || undefined}>
              {ad.paymentReference || (isComplimentary ? 'Complimentary placement' : legacyCampaign ? 'No payment record' : 'Not issued yet')}
            </p>
            {unpaid && !isDraft && (
              <Button size="sm" variant="bordered" className="mt-2 font-medium" isLoading={busy} onPress={() => void pay()}>
                {ad.paymentStatus === 'failed' || ad.paymentStatus === 'abandoned' ? 'Retry payment' : 'Pay now'}
              </Button>
            )}
          </div>
        </div>
        <p className="mt-4 text-xs text-default-500">
          {isComplimentary
            ? 'This campaign was applied from a complimentary placement. No card was charged, and the campaign follows the same distribution process as a paid one.'
            : 'Quick Ads verifies every payment with Paystack on the server before the advertisement can be distributed. Payment success unlocks the campaign; it does not guarantee a particular number of views.'}
        </p>
      </Panel>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard icon={<Inbox className="h-4 w-4" />} label="Messages sent" value={compact(ad.sentCount)} />
        <StatCard icon={<CheckCircle2 className="h-4 w-4" />} label="Confirmed deliveries" value={compact(ad.deliveredCount)} />
        <StatCard icon={<Users className="h-4 w-4" />} label="Unique recipients" value={compact(uniqueReached)} />
        <StatCard icon={<Eye className="h-4 w-4" />} label="Page views" value={compact(ad.views || 0)} />
        <StatCard icon={<AlertTriangle className="h-4 w-4" />} label="Failed" value={compact(failed)} />
      </div>

      <Panel title="Campaign report">
        <CampaignReport ad={ad} />
      </Panel>

      <Modal isOpen={packageOpen} onOpenChange={setPackageOpen} size="lg">
        <ModalContent>{(close) => <>
          <ModalHeader>Choose an advertising package</ModalHeader>
          <ModalBody>
            <p className="text-sm text-default-500">One payment per campaign. No subscription or recurring billing.</p>
            <div className="mt-2">
              <PackageSelector value={packageChoice} onChange={setPackageChoice} hint="100 messages · ₦1,000" />
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={close}>Cancel</Button>
            <Button color="primary" className="font-medium" isLoading={busy} onPress={() => { setPackageOpen(false); void pay(packageChoice); }}>Continue to payment</Button>
          </ModalFooter>
        </>}</ModalContent>
      </Modal>

      <Modal isOpen={confirm} onOpenChange={setConfirm} size="sm">
        <ModalContent>{(close) => <>
          <ModalHeader>Delete this advertisement?</ModalHeader><ModalBody><p className="text-sm text-default-500">Future delivery stops immediately and the advertisement is removed from your list. Payment history and delivery records are kept for your account.</p></ModalBody>
          <ModalFooter><Button variant="light" onPress={close}>Cancel</Button><Button color="danger" isLoading={busy} onPress={() => void remove()}>Delete</Button></ModalFooter>
        </>}</ModalContent>
      </Modal>
    </div>
  );
}
