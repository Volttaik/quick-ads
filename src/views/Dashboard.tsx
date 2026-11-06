'use client';

import Link from 'next/link';
import { Eye, Send, AlertTriangle, Radio, Plus, ArrowUpRight, Megaphone } from 'lucide-react';
import { Avatar, Button, Chip } from '@heroui/react';
import ViewsChart from '@/components/ViewsChart';
import { AdCard, FadeIn, PageHeader, Panel, StatCard, Stars } from '@/components/ui';
import { compact, useStore } from '@/lib/store';

const campaignColor = { queued: 'default', running: 'primary', paused: 'warning', completed: 'success', cancelled: 'danger', failed: 'danger' } as const;

export default function Dashboard() {
  const { profile, ads, reviews, notifications, stats, loading } = useStore();
  const active = ads.filter((ad) => ad.status === 'active');
  const chart = (stats?.activity || []).map((point) => ({ day: point.day, views: point.attempts, clicks: point.successful }));
  const connection = stats?.connection;

  return (
    <div className="relative isolate flex flex-col gap-6 [&>*:not(img)]:relative">
      <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/a1GfDqttvuFU85wMdLJEV9/img_0Oxc3VvHJbZfUyel.jpg" alt="Character looking through binoculars" className="character pointer-events-none absolute -top-4 right-0 -z-0 hidden h-[340px] w-auto opacity-95 md:block lg:h-[400px]" />
      <PageHeader eyebrow="Overview" title={`Welcome back, ${profile.name.split(' ')[0]}`} subtitle={loading ? 'Loading your live workspace…' : `${stats?.publishedAds ?? active.length} ads published · ${stats?.activeCampaigns ?? 0} active campaigns.`}
        actions={<><Button as={Link} href="/app/create" color="primary" size="sm" startContent={<Plus className="h-4 w-4" />} className="font-medium">New ad</Button><Button as={Link} href="/app/ad-service" variant="bordered" size="sm" className="bg-background font-medium">Ad Service</Button></>} />

      <FadeIn delay={0.05}>
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">
          <StatCard icon={<Megaphone />} label="Published ads" value={String(stats?.publishedAds ?? 0)} />
          <StatCard icon={<Send />} label="Successful sends" value={compact(stats?.successfulSends ?? 0)} />
          <StatCard icon={<AlertTriangle />} label="Failed sends" value={compact(stats?.failedSends ?? 0)} />
          <StatCard icon={<Radio />} label="Ad Service" value={connection?.status === 'connected' ? 'Connected' : connection?.status === 'unavailable' ? 'Not configured' : 'Offline'} />
        </div>
      </FadeIn>

      <FadeIn delay={0.1}>
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title="Distribution this week" className="lg:col-span-2" action={<span className="text-xs text-default-500">Attempts · Successful</span>}>
            {chart.length ? <ViewsChart data={chart} /> : <div className="grid h-[260px] place-items-center text-sm text-default-500">No distribution activity yet. Publish an ad and start a campaign.</div>}
          </Panel>
          <Panel title="Latest reviews" action={<Link href="/app/reviews" className="text-sm text-primary">View all</Link>}>
            {reviews.length === 0 ? <p className="py-10 text-center text-sm text-default-500">No reviews yet.</p> : (
              <div className="flex flex-col divide-y divide-default-100">
                {reviews.slice(0, 4).map((review) => (
                  <div key={review.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                    <Avatar name={review.name} size="sm" className="shrink-0" />
                    <div className="min-w-0"><div className="flex items-center gap-2"><p className="text-sm font-medium">{review.name}</p><Stars value={review.rating} size="h-3 w-3" /></div><p className="line-clamp-2 text-sm text-default-500">{review.text}</p></div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </FadeIn>

      <FadeIn delay={0.13}>
        <Panel title="Recent campaigns" action={<Link href="/app/ad-service" className="text-sm text-primary">Ad Service <ArrowUpRight className="inline h-3.5 w-3.5" /></Link>}>
          {stats?.recentCampaigns?.length ? (
            <div className="flex flex-col divide-y divide-default-100">
              {stats.recentCampaigns.slice(0, 5).map((campaign) => (
                <div key={campaign.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <p className="flex-1 truncate text-sm font-medium">{campaign.adTitle || 'Advertisement'}</p>
                  <span className="text-xs text-default-500">{campaign.sent}/{campaign.total} sent · {campaign.failed} failed</span>
                  <Chip size="sm" variant="flat" color={campaignColor[campaign.status]} className="capitalize">{campaign.status}</Chip>
                </div>
              ))}
            </div>
          ) : <p className="py-6 text-center text-sm text-default-500">No campaigns yet.</p>}
        </Panel>
      </FadeIn>

      <FadeIn delay={0.15}>
        <div className="mb-3 flex items-center justify-between"><h2 className="text-[15px] font-semibold">Live ads</h2><Link href="/app/ads" className="text-sm text-primary">Manage ads</Link></div>
        {active.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{active.slice(0, 3).map((ad) => <AdCard key={ad.id} ad={ad} />)}</div> : (
          <div className="rounded-large border border-dashed border-default-300 py-10 text-center">
            <p className="text-sm text-default-500">No live ads yet.</p>
            <Button as={Link} href="/app/create" size="sm" color="primary" className="mt-3">Create your first ad</Button>
          </div>
        )}
      </FadeIn>

      <section>
        <div className="mb-3 flex items-center justify-between"><h2 className="text-[15px] font-semibold">Recent activity</h2><Link href="/app/notifications" className="text-sm text-primary">See all</Link></div>
        {notifications.length === 0 ? <p className="border-y border-default-200 py-6 text-center text-sm text-default-500">No notifications yet.</p> : (
          <div className="flex flex-col divide-y divide-default-200 border-y border-default-200 [&>div]:!py-3">
            {notifications.slice(0, 4).map((notification) => (
              <div key={notification.id} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div className="flex gap-3"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${notification.read ? 'bg-default-300' : 'bg-primary'}`} /><div><p className="text-sm font-medium">{notification.title}</p><p className="text-sm text-default-500">{notification.body}</p></div></div>
                <span className="shrink-0 text-xs text-default-400">{notification.time}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
