'use client';

import type { ReactNode } from 'react';
import { HeroUIProvider } from '@heroui/react';
import { MotionConfig } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { Toaster } from 'sonner';

export default function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <HeroUIProvider navigate={(href) => router.push(href)} useHref={(href) => href}>
      <MotionConfig reducedMotion="user">
        {children}
        <Toaster position="top-center" richColors />
      </MotionConfig>
    </HeroUIProvider>
  );
}
