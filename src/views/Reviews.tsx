'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Avatar, Button, Card, CardBody, Textarea } from '@heroui/react';
import { cn } from '@/lib/utils';
import { PageHeader, Panel, Stars } from '@/components/ui';
import { useStore } from '@/lib/store';

export default function Reviews() {
  const { reviews, ads, replyReview } = useStore();
  const [filter, setFilter] = useState(0);
  const [replying, setReplying] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const average = reviews.reduce((sum, review) => sum + review.rating, 0) / (reviews.length || 1);
  const list = reviews.filter((review) => !filter || review.rating === filter);

  const submit = async (id: string) => {
    setBusy(true);
    try {
      await replyReview(id, text.trim());
      setReplying(null);
      toast.success('Reply posted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not post the reply.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Reviews" title="What buyers are saying" subtitle="Reply to reviews to build trust with new customers."
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/3mHjbPu4SNAhZ3m5uJnYh1/img_VkMnY2Jeu_uD07py.jpg" alt="Character giving thumbs up" />} />
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <Panel className="h-fit">
          <p className="text-4xl font-semibold tracking-tight">{average.toFixed(1)}</p>
          <Stars value={average} /><p className="mt-1 text-sm text-default-500">{reviews.length} reviews</p>
          <div className="mt-5 flex flex-col gap-1">{[5, 4, 3, 2, 1].map((score) => {
            const count = reviews.filter((review) => review.rating === score).length;
            return (
              <button key={score} onClick={() => setFilter(filter === score ? 0 : score)} className={cn('flex items-center gap-3 rounded-small px-2 py-1.5 text-sm transition-colors', filter === score ? 'bg-primary/10 text-primary' : 'hover:bg-default-100')}>
                <span className="w-3">{score}</span><div className="h-1.5 flex-1 rounded-full bg-default-100"><div className="h-1.5 rounded-full bg-warning" style={{ width: `${reviews.length ? (count / reviews.length) * 100 : 0}%` }} /></div><span className="w-4 text-right text-default-500">{count}</span>
              </button>
            );
          })}</div>
        </Panel>
        <div className="flex flex-col gap-3">
          {list.map((review) => {
            const ad = ads.find((candidate) => candidate.id === review.adId);
            return (
              <Card key={review.id} shadow="none" className="border border-default-200"><CardBody className="p-5">
                <div className="flex items-start gap-3">
                  <Avatar name={review.name} size="sm" />
                  <div className="flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium">{review.name}</p><span className="text-xs text-default-400">{review.date}</span></div>
                    <div className="flex items-center gap-2"><Stars value={review.rating} size="h-3 w-3" />{ad && <span className="text-xs text-default-500">on {ad.title}</span>}</div></div>
                </div>
                <p className="mt-3 text-sm text-default-700">{review.text}</p>
                {review.reply && replying !== review.id && <div className="mt-3 rounded-medium border-l-2 border-primary bg-default-50 px-3 py-2 text-sm"><span className="font-medium">Your reply · </span><span className="text-default-600">{review.reply}</span></div>}
                {replying === review.id ? (
                  <div className="mt-3 flex flex-col gap-2"><Textarea variant="bordered" value={text} onValueChange={setText} placeholder="Write a reply…" minRows={2} />
                    <div className="flex gap-2"><Button size="sm" color="primary" isLoading={busy} isDisabled={!text.trim()} onPress={() => void submit(review.id)}>Post reply</Button><Button size="sm" variant="light" onPress={() => setReplying(null)}>Cancel</Button></div></div>
                ) : <Button size="sm" variant="light" className="mt-2 w-fit px-2 text-primary" onPress={() => { setReplying(review.id); setText(review.reply ?? ''); }}>{review.reply ? 'Edit reply' : 'Reply'}</Button>}
              </CardBody></Card>
            );
          })}
          {list.length === 0 && <p className="py-10 text-center text-sm text-default-500">{reviews.length ? 'No reviews with that rating.' : 'No reviews yet. Reviews appear after customers rate your ads.'}</p>}
        </div>
      </div>
    </div>
  );
}
