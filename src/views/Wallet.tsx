'use client';

import { Megaphone, Wallet as WalletIcon } from 'lucide-react';
import { Card, CardBody, Progress } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';
import { naira, useStore } from '@/lib/store';

export default function WalletPage() {
  const { ads, stats } = useStore();
  const budget = ads.reduce((sum, ad) => sum + ad.budget, 0);
  const spent = ads.reduce((sum, ad) => sum + ad.spent, 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Wallet & billing" title="Campaign budgets" subtitle="Budgets are configured per advertisement. Payment collection is not enabled in this deployment."
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/tehFF7T9YUDRwabVLHjzLK/img_gRUi6yXPAD61SmWJ.jpg" alt="Character holding coins" />} />
      <div className="grid gap-4 md:grid-cols-3">
        <Card shadow="none" className="bg-zinc-900 text-white md:col-span-2"><CardBody className="gap-1 p-6">
          <p className="text-sm text-zinc-400">Total configured budget</p><p className="text-4xl font-semibold tracking-tight">{naira(budget)}</p>
          <p className="mt-3 text-sm text-zinc-400">{naira(spent)} spent as recorded against your ads.</p>
        </CardBody></Card>
        <Panel><div className="flex items-center gap-2 text-default-500"><WalletIcon className="h-4 w-4" /><p className="text-sm">Active campaigns</p></div><p className="mt-2 text-2xl font-semibold tracking-tight">{stats?.activeCampaigns ?? 0}</p>
          <div className="mt-4 flex items-center gap-2 rounded-medium border border-default-200 px-3 py-2 text-sm"><Megaphone className="h-4 w-4 text-default-500" />{stats?.publishedAds ?? 0} published ads</div></Panel>
      </div>
      <Panel title="Budgets by ad">
        {ads.length === 0 ? <p className="py-8 text-center text-sm text-default-500">No ads yet.</p> : (
          <div className="flex flex-col divide-y divide-default-100">
            {ads.map((ad) => (
              <div key={ad.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-3"><p className="truncate text-sm font-medium">{ad.title}</p><span className="shrink-0 text-xs text-default-500">{naira(ad.spent)} / {naira(ad.budget)}</span></div>
                <Progress size="sm" className="mt-2" aria-label={`${ad.title} budget`} value={ad.budget > 0 ? Math.min(100, (ad.spent / ad.budget) * 100) : 0} color="primary" />
              </div>
            ))}
          </div>
        )}
      </Panel>
      <p className="text-xs text-default-500">Quick Ads does not collect card payments in this build. Add a payment provider before charging advertisers or allowing wallet top-ups.</p>
    </div>
  );
}
