'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  Loader2,
  MessageSquare,
  MousePointerClick,
  Send,
  Target,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { Button, Chip } from '@heroui/react';
import { compact } from '@/lib/store';
import type { Ad, CampaignRecipient, CampaignReport as CampaignReportData } from '@/lib/types';

const recipientStatus: Record<
  CampaignRecipient['status'],
  { label: string; color: 'success' | 'primary' | 'default' | 'danger'; icon: React.ReactNode }
> = {
  queued: { label: 'Queued', color: 'default', icon: <Clock className="h-3.5 w-3.5" /> },
  submitting: { label: 'Sending', color: 'default', icon: <Loader2 className="h-3.5 w-3.5 animate-spin" /> },
  submitted: { label: 'Submitted', color: 'default', icon: <Send className="h-3.5 w-3.5" /> },
  accepted: { label: 'Accepted', color: 'primary', icon: <Check className="h-3.5 w-3.5" /> },
  delivered: { label: 'Delivered', color: 'success', icon: <CheckCheck className="h-3.5 w-3.5" /> },
  unknown: { label: 'Unconfirmed', color: 'default', icon: <AlertTriangle className="h-3.5 w-3.5" /> },
  failed: { label: 'Failed', color: 'danger', icon: <X className="h-3.5 w-3.5" /> },
  rejected: { label: 'Rejected', color: 'danger', icon: <X className="h-3.5 w-3.5" /> },
  skipped: { label: 'Skipped', color: 'default', icon: <Clock className="h-3.5 w-3.5" /> },
  duplicate: { label: 'Duplicate', color: 'default', icon: <Check className="h-3.5 w-3.5" /> },
};

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-medium border border-default-200 bg-background px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-default-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tracking-tight">{value}</p>
      {hint && <p className="text-[11px] text-default-400">{hint}</p>}
    </div>
  );
}

export function CampaignReport({ ad, embedded = false }: { ad: Ad; embedded?: boolean }) {
  const [open, setOpen] = useState(embedded);
  const [report, setReport] = useState<CampaignReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const loaded = useRef(false);
  const request = useRef(0);

  const load = useCallback(
    async (page: number, append = false) => {
      const token = ++request.current;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError('');
      }
      try {
        const response = await fetch(`/api/ads/${ad.id}/report?page=${page}&pageSize=20`, {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        const data = (await response.json().catch(() => ({}))) as {
          report?: CampaignReportData;
          error?: string;
        };
        if (!response.ok || !data.report) {
          throw new Error(data.error || 'Could not load this campaign report.');
        }
        if (token !== request.current) return;
        setReport((current) =>
          append && current
            ? {
                ...data.report!,
                recipients: {
                  ...data.report!.recipients,
                  items: [...current.recipients.items, ...data.report!.recipients.items],
                },
              }
            : data.report!,
        );
        loaded.current = true;
      } catch (caught) {
        if (token !== request.current) return;
        setError(caught instanceof Error ? caught.message : 'Could not load this campaign report.');
      } finally {
        if (token === request.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [ad.id],
  );

  useEffect(() => {
    if (open && !loaded.current) void load(1);
  }, [open, load]);

  const today = report?.daily?.at(-1);
  const progress = report?.campaign.progress ?? ad.campaign?.progress ?? 0;
  const remaining = Math.max(0, report?.campaign.remaining ?? 0);
  const clampedProgress = Math.min(100, Math.max(0, progress));

  return (
    <div className="rounded-large border border-default-200">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
        aria-expanded={open}
      >
        <span className="grid h-9 w-9 place-items-center rounded-medium bg-orange-50 text-primary">
          <Send className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">Campaign report</span>
          <span className="block text-xs text-default-500">
            {report
              ? `${compact(report.totalSent)} sent · ${compact(report.delivered)} delivered · ${report.deliveryRate}% delivery rate`
              : 'Delivery reports, message pages and audience'}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="border-t border-default-200 p-4">
          {loading && !report ? (
            <div className="grid place-items-center py-10"><Loader2 className="h-5 w-5 animate-spin text-default-400" /></div>
          ) : error ? (
            <div className="flex items-center justify-between gap-3 rounded-medium bg-danger-50 px-3 py-2 text-sm text-danger">
              <span>{error}</span>
              <Button size="sm" variant="flat" onPress={() => void load(1)}>Retry</Button>
            </div>
          ) : report ? (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                <Metric label="Messages sent" value={compact(report.totalSent)} hint="Accepted by the network" />
                <Metric label="Delivered" value={compact(report.delivered)} hint="Provider confirmation" />
                <Metric label="Failed" value={compact(report.failed)} hint="Rejected or undelivered" />
                <Metric label="Pending" value={compact(report.pending)} hint={report.unknown ? `${compact(report.unknown)} unconfirmed` : 'Awaiting status'} />
                <Metric label="Message pages" value={compact(report.pages)} hint="Pages used" />
                <Metric label="Delivery rate" value={`${report.deliveryRate}%`} hint="Delivered / sent" />
              </div>

              <div className="grid gap-2 sm:grid-cols-3">
                <Metric label="Recipients reached" value={compact(report.campaign.uniqueReached)} hint={`Target ${compact(report.campaign.targetReach)}`} />
                <Metric label="Sent today" value={compact(report.sentToday)} hint={`${compact(report.sentYesterday)} yesterday`} />
                <Metric label="Link clicks" value={compact(report.clicks)} hint="Public page contacts" />
              </div>

              <div className="grid gap-2 sm:grid-cols-4">
                <Metric
                  label="Current batch"
                  value={report.campaign.currentBatch ? `#${compact(report.campaign.currentBatch)}` : 'Not started'}
                  hint={`Up to ${compact(report.campaign.batchSize || 100)} recipients`}
                />
                <Metric
                  label="Recipients submitted"
                  value={compact(report.totalSent)}
                  hint={`of ${compact(report.campaign.targetReach)} purchased`}
                />
                <Metric
                  label="Last batch"
                  value={report.campaign.lastBatchAt ? new Date(report.campaign.lastBatchAt).toLocaleTimeString() : '—'}
                  hint="Submission time"
                />
                <Metric
                  label="Next batch"
                  value={
                    report.campaign.nextBatchAt
                      ? `${Math.max(0, Math.ceil((Date.parse(report.campaign.nextBatchAt) - Date.now()) / 1000))}s`
                      : report.campaign.remaining > 0 ? 'Due now' : 'Complete'
                  }
                  hint={
                    report.campaign.remaining > 0
                      ? `~${Math.max(1, Math.ceil(report.campaign.estimatedRemainingSeconds ? report.campaign.estimatedRemainingSeconds / 60 : 1))} min left`
                      : 'All recipients processed'
                  }
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-default-500">
                  <span className="flex items-center gap-1.5"><Target className="h-3.5 w-3.5" />Campaign progress</span>
                  <span>{progress}%</span>
                </div>
                <div
                  className="h-2 overflow-hidden rounded-full bg-default-100"
                  role="progressbar"
                  aria-label="Campaign progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={clampedProgress}
                >
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out"
                    style={{ width: `${clampedProgress}%` }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-default-500">
                  <span className="flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{report.campaign.startsAt ? new Date(report.campaign.startsAt).toLocaleDateString() : 'Not started'} to {report.campaign.endsAt ? new Date(report.campaign.endsAt).toLocaleDateString() : 'no end date'}</span>
                  <span className="flex items-center gap-1"><MessageSquare className="h-3.5 w-3.5" />{report.packageName || 'Legacy campaign'}</span>
                  <span className="flex items-center gap-1"><MousePointerClick className="h-3.5 w-3.5" />{compact(report.clicks)} clicks</span>
                  <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" />{compact(report.eligibleRemaining)} eligible now</span>
                </div>
                {remaining > 0 && (
                  <p className="mt-2 rounded-medium bg-default-50 px-3 py-2 text-xs text-default-500">
                    {compact(remaining)} recipient{remaining === 1 ? '' : 's'} still to reach. Delivery continues automatically in batches, and a
                    recipient whose two-day window is still open is retried rather than skipped. No action is needed.
                  </p>
                )}
                {report.failed > 0 && (
                  <p className="mt-2 text-xs text-default-400">
                    {compact(report.failed)} message{report.failed === 1 ? '' : 's'} could not be delivered by the network. Each one is replaced from the
                    audience when the package still has room, so the paid quantity is filled from another number.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {[['Sent', report.totalSent], ['Delivered', report.delivered], ['Failed', report.failed], ['Pending', report.pending]].map(([label, value]) => (
                  <Chip key={String(label)} size="sm" variant="flat">{label} · {compact(Number(value))}</Chip>
                ))}
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-medium">Recipients</p>
                  <span className="text-xs text-default-500">{compact(report.recipients.total)} reached</span>
                </div>
                {report.recipients.items.length === 0 ? (
                  <p className="py-6 text-center text-sm text-default-500">No messages have been submitted yet.</p>
                ) : (
                  <div className="flex flex-col divide-y divide-default-100">
                    {report.recipients.items.map((recipient, index) => {
                      const status = recipientStatus[recipient.status] || recipientStatus.queued;
                      return (
                        <div key={`${recipient.maskedPhone}-${index}`} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-orange-50 text-primary"><UserRound className="h-4 w-4" /></span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{recipient.name}</p>
                            <p className="text-xs text-default-500">{recipient.maskedPhone} · {recipient.pages} page{recipient.pages === 1 ? '' : 's'}{recipient.sentAt ? ` · ${new Date(recipient.sentAt).toLocaleDateString()}` : ''}</p>
                          </div>
                          <Chip size="sm" variant="flat" color={status.color} startContent={status.icon}>{status.label}</Chip>
                        </div>
                      );
                    })}
                  </div>
                )}
                {report.recipients.hasMore && (
                  <div className="mt-3 text-center">
                    <Button size="sm" variant="flat" isLoading={loadingMore} onPress={() => void load(report.recipients.page + 1, true)}>Load more</Button>
                  </div>
                )}
              </div>

              <div>
                <p className="mb-2 text-sm font-medium">Campaign timeline</p>
                {report.timeline.length === 0 ? <p className="text-sm text-default-500">No campaign activity yet.</p> : (
                  <div className="flex flex-col gap-2">
                    {report.timeline.slice().reverse().map((event, index) => (
                      <div key={`${event.type}-${event.at}-${index}`} className="flex gap-3 text-sm">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                        <div className="min-w-0">
                          <p className="font-medium">{event.title}</p>
                          <p className="text-default-500">{event.description}</p>
                          <p className="text-xs text-default-400">{new Date(event.at).toLocaleString()}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <p className="text-[11px] leading-relaxed text-default-400">
                “Submitted” means the telecom network accepted the request. “Delivered” is only shown after the network confirms delivery.
                Recipient numbers are masked; raw phone numbers never leave the server.
              </p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
