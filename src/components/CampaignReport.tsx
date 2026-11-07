'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  Eye,
  Loader2,
  MousePointerClick,
  Send,
  Target,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { Button, Chip } from '@heroui/react';
import { compact } from '@/lib/store';
import { formatNaira } from '@/lib/packages';
import type { Ad, CampaignRecipient, CampaignReport as CampaignReportData } from '@/lib/types';

const recipientStatus: Record<
  CampaignRecipient['status'],
  { label: string; color: 'success' | 'primary' | 'default' | 'danger'; icon: ReactNode }
> = {
  sent: { label: 'Sent', color: 'default', icon: <Check className="h-3.5 w-3.5" /> },
  delivered: { label: 'Delivered', color: 'primary', icon: <CheckCheck className="h-3.5 w-3.5" /> },
  read: { label: 'Read', color: 'success', icon: <CheckCheck className="h-3.5 w-3.5" /> },
  failed: { label: 'Failed', color: 'danger', icon: <X className="h-3.5 w-3.5" /> },
  skipped: { label: 'Skipped', color: 'default', icon: <Clock className="h-3.5 w-3.5" /> },
};

function RecipientAvatar({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  if (url && !failed) {
    return (
      <img
        src={url}
        alt=""
        aria-hidden
        className="h-9 w-9 shrink-0 rounded-full border border-default-200 object-cover"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-orange-50 text-primary"
      title={name ? `Default avatar for ${name}` : 'Default avatar'}
    >
      <UserRound className="h-4 w-4" />
    </span>
  );
}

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
    loaded.current = false;
    setReport(null);
    setError('');
    setOpen(embedded);
  }, [ad.id, embedded]);

  useEffect(() => {
    if (open && !loaded.current && !loading && !error) void load(1);
    // `load` is keyed by the advertisement id; this intentionally fetches once
    // when the section opens rather than on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ad.id]);

  const target = Number(
    report?.campaign.targetReach || ad.campaign?.targetReach || ad.package?.targetReach || 0,
  );
  const reached = Number(
    report?.campaign.uniqueReached ?? ad.campaign?.uniqueReached ?? ad.reachedCount,
  ) || 0;
  const progress = target > 0 ? Math.min(100, Math.round((reached / target) * 100)) : 0;
  const today = report?.daily.length ? report.daily[report.daily.length - 1] : null;
  const startsAt = report?.campaign.startsAt ?? ad.campaign?.startsAt;
  const endsAt = report?.campaign.endsAt ?? ad.campaign?.endsAt;
  const period =
    startsAt && endsAt
      ? `${new Date(startsAt).toLocaleDateString()} – ${new Date(endsAt).toLocaleDateString()}`
      : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
            <span>{ad.package?.name || 'Campaign'}</span>
            {ad.package && <span className="text-default-400">·</span>}
            {ad.package && <span className="text-default-500">{formatNaira(ad.package.price)}</span>}
            {ad.campaign?.durationDays ? (
              <span className="text-default-400">· {ad.campaign.durationDays}-day campaign</span>
            ) : null}
          </p>
          <p className="mt-1 text-xs text-default-500">
            {target > 0
              ? `${compact(reached)} / ${compact(target)} unique recipients · ${compact(today?.sent ?? report?.sentToday ?? ad.sentToday)} sent today`
              : 'Distribution history for this advertisement.'}
            {period ? ` · ${period}` : ''}
          </p>
        </div>
        {!embedded && (
          <Button
            size="sm"
            variant="bordered"
            className="font-medium"
            onPress={() => setOpen((value) => !value)}
            endContent={<ChevronDown className={open ? 'h-4 w-4 rotate-180 transition-transform' : 'h-4 w-4 transition-transform'} />}
          >
            {open ? 'Hide campaign details' : 'View campaign details'}
          </Button>
        )}
      </div>

      {target > 0 && (
        <div>
          <div
            className="h-2 overflow-hidden rounded-full bg-default-100"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            aria-label="Campaign reach progress"
          >
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} />
          </div>
          <div className="mt-1.5 flex flex-wrap justify-between gap-2 text-[11px] text-default-500">
            <span>
              {target > 0 && reached >= target
                ? 'Target reached.'
                : `${compact(Math.max(0, target - reached))} remaining to reach the package target.`}
            </span>
            <span>{progress}% complete</span>
          </div>
        </div>
      )}

      {open && (
        <div className="flex flex-col gap-5 border-t border-default-100 pt-4">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-default-500" aria-live="polite">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading campaign report…
            </div>
          )}

          {!loading && error && (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-medium border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <p className="flex-1">{error}</p>
              <Button size="sm" variant="bordered" className="border-danger-200 bg-background" onPress={() => void load(1)}>
                Retry
              </Button>
            </div>
          )}

          {!loading && !error && report && (
            <>
              <section>
                <h3 className="text-sm font-semibold">Today&apos;s performance</h3>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Metric label="Sent today" value={compact(today?.sent ?? report.sentToday)} hint={`Yesterday ${compact(report.sentYesterday)}`} />
                  <Metric label="Delivered today" value={compact(today?.delivered ?? 0)} hint="Confirmed today" />
                  <Metric label="Read today" value={compact(today?.read ?? 0)} hint="Read receipts today" />
                  <Metric label="Clicks today" value={compact(today?.clicks ?? 0)} hint="Tracked link clicks" />
                </div>
              </section>

              <section>
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <Target className="h-4 w-4 text-primary" /> Campaign overview
                </h3>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Metric label="Unique reached" value={compact(report.campaign.uniqueReached)} />
                  <Metric label="Target" value={target > 0 ? compact(target) : '—'} />
                  <Metric label="Remaining" value={target > 0 ? compact(report.campaign.remaining) : '—'} />
                  <Metric
                    label="Status"
                    value={report.campaign.status ? report.campaign.status.replace(/_/g, ' ') : '—'}
                    hint={report.campaign.durationDays ? `${report.campaign.durationDays} days` : undefined}
                  />
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Metric label="Total sent" value={compact(report.totalSent)} hint="Successful submissions" />
                  <Metric label="Total delivered" value={compact(report.delivered)} hint="Genuine receipts" />
                  <Metric label="Total read" value={compact(report.read)} hint="Read receipts" />
                  <Metric label="Total clicks" value={compact(report.clicks)} hint="Tracked redirects" />
                </div>
                {report.statusViews !== null && (
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Metric label="Status views" value={compact(report.statusViews)} hint="Observed only" />
                  </div>
                )}
                {target > 0 && report.campaign.shortfall > 0 && report.campaign.status && ['expired', 'completed'].includes(report.campaign.status) && (
                  <p className="mt-2 text-xs text-default-500">
                    The campaign ended with {compact(report.campaign.shortfall)} of the {compact(target)} target not reached. Only genuine recipient sends are counted.
                  </p>
                )}
                <div className="mt-3 grid gap-2 text-xs text-default-500 sm:grid-cols-2">
                  <p className="flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" />{report.campaign.startsAt ? `Started ${new Date(report.campaign.startsAt).toLocaleDateString()}` : 'Start date not recorded'}</p>
                  <p className="flex items-center gap-1.5"><Send className="h-3.5 w-3.5" />{report.campaign.endsAt ? `Ends ${new Date(report.campaign.endsAt).toLocaleDateString()}` : 'No end date recorded'}</p>
                </div>
              </section>

              <section>
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <CalendarDays className="h-4 w-4 text-primary" /> Distribution schedule
                </h3>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Metric
                    label="Daily cadence"
                    value={report.campaign.dailyQuota ? `Up to ${compact(report.campaign.dailyQuota)}/day` : '—'}
                    hint="Adjusted to remaining target"
                  />
                  <Metric
                    label="Eligible now"
                    value={compact(report.eligibleRemaining)}
                    hint="After daily and 7-day limits"
                  />
                  <Metric
                    label="Next batch"
                    value={
                      report.nextBatchAt
                        ? new Date(report.nextBatchAt).toLocaleString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                          })
                        : report.campaign.status === 'active'
                          ? 'Ready for next batch'
                          : '—'
                    }
                    hint="Queue schedule"
                  />
                  <Metric label="Remaining target" value={target > 0 ? compact(report.campaign.remaining) : '—'} />
                </div>
              </section>

              <section>
                <h3 className="text-sm font-semibold">Channels</h3>
                <div className="mt-2 flex flex-wrap gap-2 text-sm">
                  <Chip size="sm" variant="flat" startContent={<Users className="h-3.5 w-3.5" />}>Individual · {compact(report.channels.recipients)}</Chip>
                  <Chip size="sm" variant="flat" startContent={<Users className="h-3.5 w-3.5" />}>Groups · {compact(report.channels.groups)}</Chip>
                  <Chip size="sm" variant="flat" startContent={<Eye className="h-3.5 w-3.5" />}>Status · {compact(report.channels.status)}</Chip>
                </div>
                <p className="mt-2 text-xs text-default-500">
                  This is a message delivery report, not a viewer count. Each channel is counted separately.
                </p>
              </section>

              <section>
                <h3 className="text-sm font-semibold">Daily activity <span className="font-normal text-default-400">({report.timezone})</span></h3>
                {report.daily.length === 0 ? (
                  <p className="mt-2 py-4 text-center text-sm text-default-500">No daily distribution activity yet.</p>
                ) : (
                  <div className="mt-2 overflow-x-auto rounded-medium border border-default-200">
                    <table className="w-full min-w-[420px] text-left text-sm">
                      <thead className="bg-default-50 text-[11px] uppercase tracking-wide text-default-500">
                        <tr>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2 text-right">Sent</th>
                          <th className="px-3 py-2 text-right">Delivered</th>
                          <th className="px-3 py-2 text-right">Read</th>
                          <th className="px-3 py-2 text-right">Clicks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-default-100">
                        {[...report.daily].reverse().map((day) => (
                          <tr key={day.date} className={day.sent || day.clicks ? '' : 'text-default-400'}>
                            <td className="px-3 py-2">{day.label}</td>
                            <td className="px-3 py-2 text-right">{compact(day.sent)}</td>
                            <td className="px-3 py-2 text-right">{compact(day.delivered)}</td>
                            <td className="px-3 py-2 text-right">{compact(day.read)}</td>
                            <td className="px-3 py-2 text-right">{compact(day.clicks)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Recipients</h3>
                  <span className="text-xs text-default-500">{compact(report.recipients.total)} reached</span>
                </div>
                {report.recipients.items.length === 0 ? (
                  <p className="mt-2 py-6 text-center text-sm text-default-500">
                    No recipients have received this advertisement yet.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-default-100">
                    {report.recipients.items.map((recipient, index) => {
                      const status = recipientStatus[recipient.status] || recipientStatus.sent;
                      return (
                        <li key={`${recipient.name}-${index}`} className="flex items-center gap-3 py-2">
                          <RecipientAvatar url={recipient.avatarUrl} name={recipient.name} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{recipient.name}</p>
                            <p className="text-[11px] text-default-400">
                              {recipient.readAt
                                ? `Read ${new Date(recipient.readAt).toLocaleString()}`
                                : recipient.deliveredAt
                                  ? `Delivered ${new Date(recipient.deliveredAt).toLocaleString()}`
                                  : recipient.sentAt
                                    ? `Sent ${new Date(recipient.sentAt).toLocaleString()}`
                                    : ''}
                              {recipient.clicked ? ' · Link clicked' : ''}
                            </p>
                          </div>
                          <Chip size="sm" variant="flat" color={status.color} startContent={status.icon}>
                            {status.label}
                          </Chip>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {report.recipients.hasMore && (
                  <div className="mt-3 flex justify-center">
                    <Button
                      size="sm"
                      variant="bordered"
                      isLoading={loadingMore}
                      onPress={() => void load(report.recipients.page + 1, true)}
                    >
                      Load more recipients
                    </Button>
                  </div>
                )}
              </section>

              <section>
                <h3 className="text-sm font-semibold">Distribution timeline</h3>
                {report.timeline.length === 0 ? (
                  <p className="mt-2 py-4 text-center text-sm text-default-500">No campaign events recorded yet.</p>
                ) : (
                  <ol className="mt-2 flex flex-col gap-3">
                    {report.timeline.map((event, index) => (
                      <li key={`${event.type}-${event.at}-${index}`} className="flex gap-3">
                        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden />
                        <div>
                          <p className="text-sm font-medium">{event.title}</p>
                          <p className="text-xs text-default-500">{event.description}</p>
                          <p className="text-[11px] text-default-400">{new Date(event.at).toLocaleString()}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <p className="text-xs text-default-500">
                Views are only shown when WhatsApp reports a verifiable Status view. Direct-message sends and deliveries are not treated as views.
                {' '}Clicks are counted once per visitor per day through a campaign-specific redirect. <MousePointerClick className="inline h-3.5 w-3.5" />
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
