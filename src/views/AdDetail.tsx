'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Users, Pencil, Pause, Play, Trash2, Send, CheckCircle2, AlertTriangle, MessageCircle, Radio } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, Button, Checkbox, Chip, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, Progress, Switch } from '@heroui/react';
import { Panel, StatCard, StatusChip, Stars, Thumb } from '@/components/ui';
import { compact, naira, useStore } from '@/lib/store';
import type { Campaign, Recipient, WhatsAppGroup } from '@/lib/types';

const campaignColor: Record<Campaign['status'], 'default' | 'primary' | 'success' | 'warning' | 'danger'> = {
  queued: 'default', running: 'primary', paused: 'warning', completed: 'success', cancelled: 'danger', failed: 'danger',
};

export default function AdDetail() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const router = useRouter();
  const { ads, adAction, deleteAd, reviews, campaigns, refreshCampaigns, campaignAction, loading } = useStore();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState('');
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [groups, setGroups] = useState<WhatsAppGroup[]>([]);
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [includeStatus, setIncludeStatus] = useState(false);
  const [includeContact, setIncludeContact] = useState(true);
  const [startNow, setStartNow] = useState(true);
  const [campaignError, setCampaignError] = useState('');
  const ad = ads.find((item) => item.id === id);

  useEffect(() => {
    if (!ad) return;
    void Promise.all([
      fetch('/api/ad-service/recipients').then((response) => response.json()),
      fetch('/api/ad-service/groups').then((response) => response.json()),
    ]).then(([recipientData, groupData]) => {
      setRecipients((recipientData as { recipients?: Recipient[] }).recipients || []);
      setGroups((groupData as { groups?: WhatsAppGroup[] }).groups || []);
    }).catch(() => toast.error('Could not load distribution contacts.'));
  }, [ad]);

  const refresh = useCallback(() => {
    void refreshCampaigns().catch(() => undefined);
  }, [refreshCampaigns]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const adCampaigns = useMemo(
    () => campaigns.filter((campaign) => campaign.adId === id),
    [campaigns, id],
  );
  const hasLiveCampaigns = adCampaigns.some((campaign) => ['queued', 'running', 'paused'].includes(campaign.status));

  useEffect(() => {
    if (!hasLiveCampaigns) return;
    const timer = window.setInterval(refresh, 5000);
    return () => window.clearInterval(timer);
  }, [hasLiveCampaigns, refresh]);

  if (loading && !ad) return <div className="py-20 text-center text-sm text-default-500">Loading advertisement…</div>;
  if (!ad) return <div className="py-20 text-center"><p className="text-default-500">Ad not found.</p><Button as={Link} href="/app/ads" className="mt-4">Back to ads</Button></div>;

  const adReviews = reviews.filter((review) => review.adId === ad.id);
  const attempts = adCampaigns.reduce((sum, campaign) => sum + campaign.total, 0);
  const sent = adCampaigns.reduce((sum, campaign) => sum + campaign.sent, 0);
  const failed = adCampaigns.reduce((sum, campaign) => sum + campaign.failed, 0);
  const eligibleRecipients = recipients.filter((recipient) => recipient.consentStatus === 'subscribed');
  const eligibleGroups = groups.filter((group) => group.status === 'joined' && group.isApproved && group.allowsPromotions);

  const lifecycle = async (action: 'submit' | 'publish' | 'pause' | 'resume' | 'archive') => {
    setBusy(action);
    try {
      await adAction(ad.id, action);
      toast.success(action === 'publish' ? 'Ad published' : action === 'submit' ? 'Submitted for review' : `Ad ${action}d`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the ad.');
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    setBusy('delete');
    try {
      await deleteAd(ad.id);
      toast.success('Ad deleted or archived where distribution history exists.');
      router.push('/app/ads');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete the ad.');
    } finally {
      setBusy('');
    }
  };

  const createCampaign = async () => {
    setCampaignError('');
    setBusy('campaign');
    try {
      const response = await fetch('/api/campaigns', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          adId: ad.id,
          recipientIds: selectedRecipients,
          groupIds: selectedGroups,
          includeStatus,
          includeContactCard: includeContact,
        }),
      });
      const data = (await response.json()) as { campaign?: Campaign; error?: string };
      if (!response.ok || !data.campaign) throw new Error(data.error || 'Could not create the campaign.');
      await refreshCampaigns();
      if (startNow) {
        try {
          await campaignAction(data.campaign.id, 'start');
          toast.success('Campaign started');
        } catch (error) {
          toast.warning(error instanceof Error ? `${error.message} The campaign is queued and can be retried.` : 'Campaign is queued.');
        }
      } else {
        toast.success('Campaign created and queued');
      }
      setSelectedRecipients([]);
      setSelectedGroups([]);
      setIncludeStatus(false);
    } catch (error) {
      setCampaignError(error instanceof Error ? error.message : 'Could not create the campaign.');
    } finally {
      setBusy('');
    }
  };

  const controlCampaign = async (campaign: Campaign, action: 'start' | 'pause' | 'resume' | 'cancel') => {
    setBusy(campaign.id);
    try {
      await campaignAction(campaign.id, action);
      toast.success(`Campaign ${action === 'cancel' ? 'cancelled' : action === 'start' ? 'started' : action === 'pause' ? 'paused' : 'resumed'}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not control the campaign.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Button variant="light" size="sm" className="w-fit px-2 text-default-500" startContent={<ArrowLeft className="h-4 w-4" />} onPress={() => router.push('/app/ads')}>My ads</Button>
      <div className="grid gap-6 md:grid-cols-[280px_1fr]">
        <Thumb ad={ad} className="aspect-square rounded-large border border-default-200" />
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2"><StatusChip status={ad.status} /><span className="text-sm text-default-500">{ad.category}</span></div>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{ad.title}</h1>
          <p className="text-default-600">{ad.description}</p>
          <p className="text-2xl font-semibold">{naira(ad.price)}</p>
          <div className="flex flex-wrap gap-1.5">{ad.audience.map((audience) => <Chip key={audience} size="sm" variant="flat">{audience}</Chip>)}</div>
          <div className="max-w-sm"><div className="mb-1 flex justify-between text-xs text-default-500"><span>{naira(ad.spent)} spent</span><span>{naira(ad.budget)} budget</span></div><Progress size="sm" aria-label="Budget" value={ad.budget > 0 ? Math.min(100, (ad.spent / ad.budget) * 100) : 0} color="primary" /><p className="mt-1 text-xs text-default-400">Runs {new Date(ad.createdAt).toLocaleDateString()} → {ad.endsAt ? new Date(ad.endsAt).toLocaleDateString() : 'no end date'}</p></div>
          <div className="mt-2 flex flex-wrap gap-2">
            {ad.status !== 'archived' && <Button as={Link} href={`/app/ads/${ad.id}/edit`} color="primary" size="sm" startContent={<Pencil className="h-4 w-4" />} className="font-medium">Edit</Button>}
            {ad.status === 'draft' && <Button variant="bordered" size="sm" isLoading={busy === 'submit'} startContent={<Send className="h-4 w-4" />} onPress={() => void lifecycle('submit')}>Submit for review</Button>}
            {ad.status === 'pending' && <Button variant="bordered" size="sm" isLoading={busy === 'publish'} startContent={<Play className="h-4 w-4" />} onPress={() => void lifecycle('publish')}>Publish</Button>}
            {ad.status === 'active' && <Button variant="bordered" size="sm" isLoading={busy === 'pause'} startContent={<Pause className="h-4 w-4" />} onPress={() => void lifecycle('pause')}>Pause</Button>}
            {ad.status === 'paused' && <Button variant="bordered" size="sm" isLoading={busy === 'resume'} startContent={<Play className="h-4 w-4" />} onPress={() => void lifecycle('resume')}>Resume</Button>}
            {ad.status !== 'archived' && <Button variant="light" size="sm" isLoading={busy === 'archive'} onPress={() => void lifecycle('archive')}>Archive</Button>}
            <Button variant="light" color="danger" size="sm" startContent={<Trash2 className="h-4 w-4" />} onPress={() => setConfirm(true)}>Delete</Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={<Send />} label="Distribution attempts" value={compact(attempts)} />
        <StatCard icon={<CheckCircle2 />} label="Sent messages" value={compact(sent)} />
        <StatCard icon={<AlertTriangle />} label="Failed sends" value={compact(failed)} />
        <StatCard icon={<Users />} label="Approved groups reached" value={String(ad.groups)} />
      </div>

      <Panel title="Ad Service and campaigns" action={<Link href="/app/ad-service" className="text-sm text-primary">Manage service</Link>}>
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium"><Radio className="h-4 w-4 text-primary" />Create a distribution campaign</div>
            <p className="mt-1 text-sm text-default-500">Only opted-in recipients and approved groups that allow promotions are selectable.</p>
            {ad.status !== 'active' ? (
              <div className="mt-4 rounded-medium border border-warning-200 bg-warning-50 p-3 text-sm text-warning-700">Publish this advertisement before creating a campaign.</div>
            ) : (
              <div className="mt-4 flex flex-col gap-4">
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-default-500">Recipients ({eligibleRecipients.length})</p>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-medium border border-default-200 p-3">
                    {eligibleRecipients.length === 0 ? <p className="text-sm text-default-500">No consented recipients. Add them in Ad Service.</p> : eligibleRecipients.map((recipient) => (
                      <Checkbox key={recipient.id} size="sm" isSelected={selectedRecipients.includes(recipient.id)} onValueChange={(checked) => setSelectedRecipients((current) => checked ? [...current, recipient.id] : current.filter((value) => value !== recipient.id))}>
                        <span className="text-sm">{recipient.name} <span className="text-default-400">+{recipient.phone}</span></span>
                      </Checkbox>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-default-500">Approved groups ({eligibleGroups.length})</p>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-medium border border-default-200 p-3">
                    {groups.length === 0 ? <p className="text-sm text-default-500">No groups saved. Add and join one in Ad Service.</p> : groups.map((group) => {
                      const eligible = eligibleGroups.some((item) => item.id === group.id);
                      return (
                        <Checkbox key={group.id} size="sm" isDisabled={!eligible} isSelected={selectedGroups.includes(group.id)} onValueChange={(checked) => setSelectedGroups((current) => checked ? [...current, group.id] : current.filter((value) => value !== group.id))}>
                          <span className="text-sm">{group.name} {!eligible && <span className="text-xs text-default-400">({group.status !== 'joined' ? group.status : !group.isApproved ? 'not approved' : 'promotions not allowed'})</span>}</span>
                        </Checkbox>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <Switch size="sm" isSelected={includeStatus} onValueChange={setIncludeStatus}>Also publish to WhatsApp Status</Switch>
                  <Switch size="sm" isSelected={includeContact} onValueChange={setIncludeContact}>Include advertiser contact card</Switch>
                  <Switch size="sm" isSelected={startNow} onValueChange={setStartNow}>Start immediately after creating</Switch>
                </div>
                {campaignError && <p className="text-sm text-danger">{campaignError}</p>}
                <Button color="primary" className="w-fit font-medium" isLoading={busy === 'campaign'} isDisabled={selectedRecipients.length + selectedGroups.length + (includeStatus ? 1 : 0) === 0} onPress={() => void createCampaign()}>Create campaign</Button>
              </div>
            )}
          </div>
          <div>
            <p className="text-sm font-medium">Recent campaigns</p>
            <div className="mt-2 flex flex-col divide-y divide-default-100">
              {adCampaigns.length === 0 ? <p className="py-8 text-center text-sm text-default-500">No campaigns yet.</p> : adCampaigns.map((campaign) => (
                <div key={campaign.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2"><Chip size="sm" variant="flat" color={campaignColor[campaign.status]} className="capitalize">{campaign.status}</Chip><span className="text-xs text-default-400">{new Date(campaign.createdAt).toLocaleString()}</span></div>
                    <span className="text-xs text-default-500">{campaign.sent}/{campaign.total} sent</span>
                  </div>
                  <Progress size="sm" className="mt-2" aria-label="Campaign progress" value={campaign.total ? ((campaign.sent + campaign.failed + campaign.skipped) / campaign.total) * 100 : 0} color={campaign.failed ? 'warning' : 'primary'} />
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-default-500">
                    <span>{campaign.delivered} delivered</span><span>·</span><span>{campaign.failed} failed</span><span>·</span><span>{campaign.pending + campaign.processing} pending</span>
                  </div>
                  <div className="mt-2 flex gap-1">
                    {campaign.status === 'queued' && <Button size="sm" variant="light" className="h-7 px-2 text-primary" isLoading={busy === campaign.id} onPress={() => void controlCampaign(campaign, 'start')}>Start</Button>}
                    {campaign.status === 'running' && <Button size="sm" variant="light" className="h-7 px-2" isLoading={busy === campaign.id} onPress={() => void controlCampaign(campaign, 'pause')}>Pause</Button>}
                    {campaign.status === 'paused' && <Button size="sm" variant="light" className="h-7 px-2" isLoading={busy === campaign.id} onPress={() => void controlCampaign(campaign, 'resume')}>Resume</Button>}
                    {['queued', 'running', 'paused'].includes(campaign.status) && <Button size="sm" variant="light" color="danger" className="h-7 px-2" isLoading={busy === campaign.id} onPress={() => void controlCampaign(campaign, 'cancel')}>Cancel</Button>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Panel>

      <Panel title={`Reviews (${adReviews.length})`} action={<Link href="/app/reviews" className="text-sm text-primary">Manage</Link>}>
        {adReviews.length === 0 ? <p className="text-sm text-default-500">No reviews yet.</p> : <div className="flex flex-col divide-y divide-default-100">{adReviews.map((review) => (
          <div key={review.id} className="flex gap-3 py-3 first:pt-0 last:pb-0"><Avatar name={review.name} size="sm" /><div><div className="flex items-center gap-2"><p className="text-sm font-medium">{review.name}</p><Stars value={review.rating} size="h-3 w-3" /></div><p className="text-sm text-default-500">{review.text}</p></div></div>
        ))}</div>}
      </Panel>

      <Panel title="Advertiser contact">
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <p><span className="text-default-500">Advertiser</span><br />{ad.advertiserName || 'Not set'}</p>
          <p><span className="text-default-500">WhatsApp</span><br />{ad.whatsapp || 'Not set'}</p>
          <p><span className="text-default-500">Website</span><br />{ad.websiteUrl || 'Not set'}</p>
          <p><span className="text-default-500">Group invitation</span><br />{ad.groupInviteUrl || 'Not set'}</p>
        </div>
      </Panel>

      <Modal isOpen={confirm} onOpenChange={setConfirm} size="sm">
        <ModalContent>{(close) => <>
          <ModalHeader>Delete this ad?</ModalHeader><ModalBody><p className="text-sm text-default-500">This can’t be undone. If campaign history exists, the ad is archived instead.</p></ModalBody>
          <ModalFooter><Button variant="light" onPress={close}>Cancel</Button><Button color="danger" isLoading={busy === 'delete'} onPress={() => void remove()}>Delete</Button></ModalFooter>
        </>}</ModalContent>
      </Modal>
    </div>
  );
}
