'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Send, CheckCircle2, Clock, AlertTriangle, MessageSquare, Gauge } from 'lucide-react';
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

  const outcomes = data
    ? [
        { name: 'Published', value: data.published },
        { name: 'In queue', value: data.pending + data.processing },
        { name: 'Failed', value: data.failed },
      ].filter((item) => item.value > 0)
    : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Analytics" title="Campaign results" subtitle="Messages, delivery reports and campaign outcomes across your advertisements."
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/cuw6rDVcs4uGwVbLyxnCmg/img_RN2fN5xiWmKLQHsR.jpg" alt="Character with magnifying glass" />}
        actions={<Tabs size="sm" selectedKey={String(range)} onSelectionChange={(key) => setRange(Number(key) as (typeof ranges)[number])}>{ranges.map((value) => <Tab key={String(value)} title={`${value} days`} />)}</Tabs>} />
      {loading && !data ? <div className="grid py-24 place-items-center"><Spinner label="Loading analytics…" /></div> : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
            <StatCard icon={<Send />} label="Messages sent" value={compact(data?.totalSent ?? 0)} />
            <StatCard icon={<CheckCircle2 />} label="Delivered" value={compact(data?.totalDelivered ?? 0)} />
            <StatCard icon={<AlertTriangle />} label="Failed messages" value={compact(data?.totalFailed ?? 0)} />
            <StatCard icon={<Clock />} label="Campaigns running" value={compact((data?.pending ?? 0) + (data?.processing ?? 0))} />
            <StatCard icon={<MessageSquare />} label="Message pages" value={compact(data?.totalPages ?? 0)} />
            <StatCard icon={<Gauge />} label="Delivery rate" value={`${data?.deliveryRate ?? 0}%`} />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title="Campaign activity" className="lg:col-span-2">
              {data?.activity.some((point) => point.submitted > 0) ? <ViewsChart data={data.activity.map((point) => ({ day: point.day, views: point.submitted, clicks: point.published }))} height={300} /> : <div className="grid h-[300px] place-items-center text-sm text-default-500">No submissions in this period.</div>}
            </Panel>
            <Panel title="Campaign outcomes">
              {outcomes.length ? <>
                <ResponsiveContainer width="100%" height={200}><PieChart><Pie data={outcomes} dataKey="value" innerRadius={58} outerRadius={85} paddingAngle={2} stroke="none">{outcomes.map((outcome, index) => <Cell key={outcome.name} fill={`hsl(var(--chart-${(index % 5) + 1}))`} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
                <div className="mt-4 flex flex-col gap-2 text-sm">{outcomes.map((outcome, index) => <div key={outcome.name} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: `hsl(var(--chart-${(index % 5) + 1}))` }} /><span className="text-default-600">{outcome.name}</span><span className="ml-auto font-medium">{compact(outcome.value)}</span></div>)}</div>
              </> : <div className="grid h-[200px] place-items-center text-sm text-default-500">Nothing submitted yet.</div>}
            </Panel>
          </div>
          <Panel title="Top campaigns by message reach">
            {data?.topAds.length ? <div className="flex flex-col divide-y divide-default-100">
              {data.topAds.map((item, index) => {
                const ad = ads.find((candidate) => candidate.id === item.id);
                return (
                  <button key={item.id} onClick={() => router.push(`/app/ads/${item.id}`)} className="flex items-center gap-4 py-3 text-left first:pt-0 last:pb-0 hover:opacity-80">
                    <span className="w-4 text-sm text-default-400">{index + 1}</span>
                    {ad ? <Thumb ad={ad} className="h-10 w-10 shrink-0 rounded-medium" /> : <span className="h-10 w-10 rounded-medium bg-default-100" />}
                    <p className="flex-1 truncate text-sm font-medium">{item.title}</p>
                    <span className="text-sm text-default-500">{compact(item.sent)} sent</span>
                  </button>
                );
              })}
            </div> : <p className="py-8 text-center text-sm text-default-500">No delivery activity in this period.</p>}
          </Panel>
        </>
      )}
    </div>
  );
}
