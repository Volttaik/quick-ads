import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import AppShell from '@/components/AppShell';
import { getSessionUser } from '@/lib/auth/session';
import { StoreProvider } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login');

  return (
    <StoreProvider initialUser={user}>
      <AppShell>{children}</AppShell>
    </StoreProvider>
  );
}
