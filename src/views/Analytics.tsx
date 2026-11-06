'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Send, CheckCircle2, Receipt, AlertTriangle } from 'lucide-react';
import { Pie, PieChart, ResponsiveContainer, Cell, Tooltip } from 'recharts';
import { Spinner, Tab, Tabs } from '@heroui/react';
import ViewsChart from '@/components/ViewsChart';
import { PageHeader, Panel, StatCard, Thumb } from '@/components/ui';
import { compact, useStore } from '@/lib/store';
import type { OwnerAnalytics } from '@/lib/db/analytics';

const ranges = [7, 30, 90] as const;

export default function Analytics() {
  const { ads } = useStore();
  const router = useRouter();
  const [range, setRange] = useState<(typeof ranges)[number]>(7);
  const [data, setData] = useState<OwnerAnalytics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/analytics?days=${range}`)
      .then((response) => response.json().then((body) => ({ response, body })))
      .then(({ response, body }) => {
        if (!active) return;
        if (!response.ok) throw new Error((body as { error?: string }).error || 'Could not load analytics.');
        setData((body as { analytics: OwnerAnalytics }).analytics);
      })
      .catch(() => { if (active) setData(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [range]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Analytics" title="See what’s working" subtitle="Distribution attempts, delivery receipts and campaign results from real records."
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/cuw6rDVcs4uGwVbLyxnCmg/img_RN2fN5xiWmKLQHsR.jpg" alt="Character with magnifying glass" />}
        actions={<Tabs size="sm" selectedKey={String(range)} onSelectionChange={(key) => setRange(Number(key) as (typeof ranges)[number])}>{ranges.map((value) => <Tab key={String(value)} title={`${value} days`} />)}</Tabs>} />
      {loading && !data ? <div className="grid py-24 place-items-center"><Spinner label="Loading analytics…" /></div> : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard icon={<Send />} label="Distribution attempts" value={compact(data?.totalAttempts ?? 0)} />
            <StatCard icon={<CheckCircle2 />} label="Successful sends" value={compact(data?.successful ?? 0)} />
            <StatCard icon={<Receipt />} label="Delivered receipts" value={compact(data?.delivered ?? 0)} />
            <StatCard icon={<AlertTriangle />} label="Failed sends" value={compact(data?.failed ?? 0)} />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title="Distribution activity" className="lg:col-span-2">
              {data?.activity.some((point) => point.attempts > 0) ? <ViewsChart data={data.activity.map((point) => ({ day: point.day, views: point.attempts, clicks: point.successful }))} height={300} /> : <div className="grid h-[300px] place-items-center text-sm text-default-500">No distribution activity in this period.</div>}
            </Panel>
            <Panel title="Sends by category">
              {data?.byCategory.length ? <>
                <ResponsiveContainer width="100%" height={200}><PieChart><Pie data={data.byCategory} dataKey="value" innerRadius={58} outerRadius={85} paddingAngle={2} stroke="none">{data.byCategory.map((_, index) => <Cell key={index} fill={`hsl(var(--chart-${(index % 5) + 1}))`} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
                <div className="mt-4 flex flex-col gap-2 text-sm">{data.byCategory.map((category, index) => <div key={category.name} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: `hsl(var(--chart-${(index % 5) + 1}))` }} /><span className="text-default-600">{category.name}</span><span className="ml-auto font-medium">{compact(category.value)}</span></div>)}</div>
              </> : <div className="grid h-[200px] place-items-center text-sm text-default-500">No successful sends yet.</div>}
            </Panel>
          </div>
          <Panel title="Top ads">
            {data?.topAds.length ? <div className="flex flex-col divide-y divide-default-100">
              {data.topAds.map((item, index) => {
                const ad = ads.find((candidate) => candidate.id === item.id);
                return (
                  <button key={item.id} onClick={() => router.push(`/app/ads/${item.id}`)} className="flex items-center gap-4 py-3 text-left first:pt-0 last:pb-0 hover:opacity-80">
                    <span className="w-4 text-sm text-default-400">{index + 1}</span>
                    {ad ? <Thumb ad={ad} className="h-10 w-10 shrink-0 rounded-medium" /> : <span className="h-10 w-10 rounded-medium bg-default-100" />}
                    <p className="flex-1 truncate text-sm font-medium">{item.title}</p>
                    <span className="text-sm text-default-500">{compact(item.successful)} sent</span>
                  </button>
                );
              })}
            </div> : <p className="py-8 text-center text-sm text-default-500">No ad activity in this period.</p>}
          </Panel>
        </>
      )}
    </div>
  );
}
