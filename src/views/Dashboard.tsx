'use client';

import Link from 'next/link';
import { AlertTriangle, Clock, Plus, Megaphone, CheckCircle2, CreditCard, Send, Users, MessageSquare, Gauge } from 'lucide-react';
import { Avatar, Button } from '@heroui/react';
import ViewsChart from '@/components/ViewsChart';
import QuickAdsBanner from '@/components/QuickAdsBanner';
import CompensationCard from '@/components/CompensationCard';
import { AdCard, FadeIn, PageHeader, Panel, StatCard, StatusChip, Stars } from '@/components/ui';
import { useStore } from '@/lib/store';

export default function Dashboard() {
  const { profile, ads, reviews, notifications, stats, loading } = useStore();
  const published = ads.filter((ad) => ad.submissionStatus === 'published');
  const chart = (stats?.activity || []).map((point) => ({
    day: point.day,
    views: point.submitted,
    clicks: point.published,
  }));

  return (
    <div className="relative isolate flex flex-col gap-6 [&>*:not(img)]:relative">
      <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/a1GfDqttvuFU85wMdLJEV9/img_0Oxc3VvHJbZfUyel.jpg" alt="Character looking through binoculars" className="character pointer-events-none absolute -top-4 right-0 -z-0 hidden h-[340px] w-auto opacity-95 md:block lg:h-[400px]" />
      <PageHeader eyebrow="Overview" title={`Welcome back, ${profile.name.split(' ')[0]}`} subtitle={loading ? 'Loading your campaigns…' : `${stats?.totalAds ?? 0} campaigns created · ${stats?.totalDelivered ?? 0} messages delivered.`}
        actions={<Button as={Link} href="/app/create" color="primary" size="sm" startContent={<Plus className="h-4 w-4" />} className="font-medium">New advertisement</Button>} />

      <CompensationCard />

      <FadeIn delay={0.05}>
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-5">
          <StatCard icon={<Megaphone />} label="Total submitted" value={String(stats?.totalAds ?? 0)} />
          <StatCard icon={<CreditCard />} label="Awaiting payment" value={String(stats?.awaitingPaymentAds ?? 0)} />
          <StatCard icon={<Clock />} label="In progress" value={String((stats?.pendingAds ?? 0) + (stats?.processingAds ?? 0))} />
          <StatCard icon={<CheckCircle2 />} label="Published" value={String(stats?.publishedAds ?? 0)} />
          <StatCard icon={<AlertTriangle />} label="Needs attention" value={String(stats?.failedAds ?? 0)} />
        </div>
      </FadeIn>

      <FadeIn delay={0.07}>
        <Panel title="Delivery performance" action={<span className="text-xs text-default-500">Live delivery reports</span>}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-6">
            <StatCard icon={<Send />} label="Messages sent" value={String(stats?.totalSent ?? 0)} />
            <StatCard icon={<CheckCircle2 />} label="Delivered" value={String(stats?.totalDelivered ?? 0)} />
            <StatCard icon={<AlertTriangle />} label="Failed" value={String(stats?.totalFailed ?? 0)} />
            <StatCard icon={<Clock />} label="Pending" value={String(stats?.totalPending ?? 0)} />
            <StatCard icon={<Users />} label="Recipients" value={String(stats?.totalRecipients ?? 0)} />
            <StatCard icon={<Gauge />} label="Delivery rate" value={`${stats?.deliveryRate ?? 0}%`} />
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-default-100 pt-4 text-sm text-default-500">
            <span className="flex items-center gap-1.5"><MessageSquare className="h-4 w-4" />{stats?.totalPages ?? 0} message pages</span>
            <span>{stats?.totalRecipients ?? 0} unique recipients reached</span>
          </div>
        </Panel>
      </FadeIn>

      <FadeIn delay={0.1}>
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title="Submissions this week" className="lg:col-span-2" action={<span className="text-xs text-default-500">Submitted · Published</span>}>
            {chart.length ? <ViewsChart data={chart} /> : <div className="grid h-[260px] place-items-center text-sm text-default-500">No submissions yet. Create an advertisement and Quick Ads will handle the rest.</div>}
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
        <Panel title="Recent submissions" action={<Link href="/app/ads" className="text-sm text-primary">View all</Link>}>
          {stats?.recentSubmissions?.length ? (
            <div className="flex flex-col divide-y divide-default-100">
              {stats.recentSubmissions.map((ad) => (
                <Link key={ad.id} href={`/app/ads/${ad.id}`} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0 hover:opacity-80">
                  <p className="flex-1 truncate text-sm font-medium">{ad.title}</p>
                  <span className="text-xs text-default-500">{ad.submittedAt ? new Date(ad.submittedAt).toLocaleDateString() : 'Not submitted'}</span>
                  <StatusChip status={ad.submissionStatus} />
                </Link>
              ))}
            </div>
          ) : <p className="py-6 text-center text-sm text-default-500">Nothing submitted yet.</p>}
        </Panel>
      </FadeIn>

      <FadeIn delay={0.15}>
        <div className="mb-3 flex items-center justify-between"><h2 className="text-[15px] font-semibold">Live advertisements</h2><Link href="/app/ads" className="text-sm text-primary">Manage submissions</Link></div>
        {published.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{published.slice(0, 3).map((ad) => <AdCard key={ad.id} ad={ad} />)}</div> : (
          <div className="rounded-large border border-dashed border-default-300 py-10 text-center">
            <p className="text-sm text-default-500">No published advertisements yet.</p>
            <Button as={Link} href="/app/create" size="sm" color="primary" className="mt-3">Submit your first advertisement</Button>
          </div>
        )}
      </FadeIn>

      <FadeIn delay={0.17}>
        <QuickAdsBanner />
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
