import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import AppShell from '@/components/AppShell';
import Onboarding from '@/components/Onboarding';
import { getSessionUser } from '@/lib/auth/session';
import { kickSmsWorker } from '@/lib/sms/worker-chain';
import { StoreProvider } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login');

  // Opening the app also nudges the delivery queue. A lost successor, a fresh
  // deployment or a repaired campaign must not sit idle until the daily run;
  // the kick is throttled and the worker only picks up work that is due.
  kickSmsWorker();

  return (
    <StoreProvider initialUser={user}>
      <AppShell>{children}</AppShell>
      {/* Opens by itself for a new account; also replayable from Settings. */}
      <Onboarding />
    </StoreProvider>
  );
}
