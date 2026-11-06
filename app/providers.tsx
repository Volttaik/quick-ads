'use client';

import type { ReactNode } from 'react';
import { HeroUIProvider } from '@heroui/react';
import { useRouter } from 'next/navigation';
import { Toaster } from 'sonner';

export default function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <HeroUIProvider navigate={(href) => router.push(href)} useHref={(href) => href}>
      {children}
      <Toaster position="top-center" richColors />
    </HeroUIProvider>
  );
}
