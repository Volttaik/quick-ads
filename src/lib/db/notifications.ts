import 'server-only';

import { all, isoNow, newId, run } from '@/lib/db/client';
import type { AppNotification } from '@/lib/types';

type NotificationRow = {
  id: string;
  user_id: string;
  title: string;
  body: string;
  kind: 'views' | 'review' | 'billing' | 'system' | 'campaign';
  read_at: string | null;
  created_at: string;
};

function relative(value: string) {
  const date = new Date(value);
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return date.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
}

export async function listNotifications(userId: string) {
  const rows = await all<NotificationRow>(
    'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100',
    [userId],
  );
  return rows.map<AppNotification>((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    kind: row.kind,
    read: Boolean(row.read_at),
    time: relative(row.created_at),
  }));
}

export async function createNotification(
  userId: string,
  input: { title: string; body: string; kind?: NotificationRow['kind'] },
) {
  await run(
    `INSERT INTO notifications (id, user_id, title, body, kind, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [newId(), userId, input.title, input.body, input.kind || 'system', isoNow()],
  );
}

export async function markNotification(userId: string, id: string) {
  await run('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?', [isoNow(), id, userId]);
}

export async function markAllNotifications(userId: string) {
  await run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', [isoNow(), userId]);
}
