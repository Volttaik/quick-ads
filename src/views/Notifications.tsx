'use client';

import { Eye, Star, Wallet, Info, Radio } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Card } from '@heroui/react';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/ui';
import { useStore } from '@/lib/store';
import type { AppNotification } from '@/lib/types';

const icons: Record<AppNotification['kind'], typeof Eye> = { views: Eye, review: Star, billing: Wallet, system: Info, campaign: Radio };

export default function Notifications() {
  const { notifications, markAllRead, markRead } = useStore();

  const read = async (id: string) => {
    try {
      await markRead(id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the notification.');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Notifications" title="Updates" subtitle="Activity on your advertisements, submissions and account."
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/h5wJ3BcwQCoy2tFMuxE89F/img_17mudEVdBHCrbw-k.jpg" alt="Character on a phone call" />}
        actions={<Button size="sm" variant="bordered" className="bg-background font-medium" isDisabled={!notifications.some((notification) => !notification.read)} onPress={() => void markAllRead()}>Mark all as read</Button>} />
      <Card shadow="none" className="divide-y divide-default-100 border border-default-200">
        {notifications.length === 0 && <p className="py-12 text-center text-sm text-default-500">No notifications yet.</p>}
        {notifications.map((notification) => {
          const Icon = icons[notification.kind] || Info;
          return (
            <button key={notification.id} onClick={() => void read(notification.id)} className={cn('flex w-full items-start gap-4 px-5 py-4 text-left transition-colors hover:bg-default-50', !notification.read && 'bg-primary/[0.03]')}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-medium border border-default-200 text-default-600"><Icon className="h-4 w-4" /></span>
              <div className="flex-1"><p className="text-sm font-medium">{notification.title}</p><p className="text-sm text-default-500">{notification.body}</p></div>
              <div className="flex flex-col items-end gap-2"><span className="text-xs text-default-400">{notification.time}</span>{!notification.read && <span className="h-2 w-2 rounded-full bg-primary" />}</div>
            </button>
          );
        })}
      </Card>
    </div>
  );
}
