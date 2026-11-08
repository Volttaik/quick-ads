'use client';

import Link from 'next/link';
import { CheckCircle2, Clock, Megaphone, XCircle } from 'lucide-react';
import { Card, CardBody } from '@heroui/react';
import { PageHeader, Panel, StatusChip } from '@/components/ui';
import { useStore } from '@/lib/store';

export default function WalletPage() {
  const { ads, stats } = useStore();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Campaign spending" title="Payments & distribution" subtitle="Each campaign is paid once. Paystack payments are verified on the server before distribution begins."
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/tehFF7T9YUDRwabVLHjzLK/img_gRUi6yXPAD61SmWJ.jpg" alt="Character holding coins" />} />
      <div className="grid gap-4 md:grid-cols-3">
        <Card shadow="none" className="bg-zinc-900 text-white md:col-span-2"><CardBody className="gap-1 p-6">
          <p className="text-sm text-zinc-400">Advertisements submitted</p><p className="text-4xl font-semibold tracking-tight">{stats?.totalAds ?? ads.length}</p>
          <p className="mt-3 text-sm text-zinc-400">{stats?.totalSent ?? 0} messages submitted and reported by our telecommunications partner.</p>
        </CardBody></Card>
        <Panel><div className="flex items-center gap-2 text-default-500"><Megaphone className="h-4 w-4" /><p className="text-sm">Published</p></div><p className="mt-2 text-2xl font-semibold tracking-tight">{stats?.publishedAds ?? 0}</p>
          <div className="mt-4 flex flex-col gap-2 text-sm">
            <span className="flex items-center gap-2"><Clock className="h-4 w-4 text-default-500" />{stats?.pendingAds ?? 0} pending</span>
            <span className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-success" />{stats?.processingAds ?? 0} processing</span>
            <span className="flex items-center gap-2"><XCircle className="h-4 w-4 text-danger" />{stats?.failedAds ?? 0} failed</span>
          </div>
        </Panel>
      </div>
      <Panel title="Your submissions">
        {ads.length === 0 ? <p className="py-8 text-center text-sm text-default-500">No advertisements yet.</p> : (
          <div className="flex flex-col divide-y divide-default-100">
            {ads.map((ad) => (
              <Link key={ad.id} href={`/app/ads/${ad.id}`} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 hover:opacity-80">
                <p className="truncate text-sm font-medium">{ad.title}</p>
                <div className="flex items-center gap-3">
                  <span className="hidden text-xs text-default-500 sm:inline">{ad.package ? `${ad.package.name} · ` : ''}{ad.distribution.sent ?? 0} sent</span>
                  <StatusChip status={ad.submissionStatus} />
                </div>
              </Link>
            ))}
          </div>
        )}
      </Panel>
      <p className="text-xs text-default-500">Delivery is billed by message page: a longer advertisement may use more than one page per recipient. Quick Ads uses Paystack. There are no subscriptions, recurring charges or automatic renewals — a package purchase covers one advertising campaign.</p>
    </div>
  );
}
