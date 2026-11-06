'use client';

import { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import { Button } from '@heroui/react';
import SiteHeader from './SiteHeader';

export default function AuthShell({ image, title, quote, children }: { image: ReactNode; title: string; quote: string; children: ReactNode }) {
  const isLogin = usePathname().startsWith('/login');
  const alternate = isLogin ? '/register' : '/login';
  return (
    <div className="relative min-h-screen bg-background">
      <SiteHeader
        links={[{ label: 'Back to home', href: '/' }, { label: isLogin ? 'Create an account' : 'Sign in instead', href: alternate }]}
        actions={<Button as={Link} href={alternate} size="sm" variant="bordered" className="bg-background font-medium">{isLogin ? 'Register' : 'Sign in'}</Button>} />
      <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-6 pb-12 pt-10 lg:min-h-[calc(100vh-4rem)] lg:grid-cols-2 lg:pt-0">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="mx-auto w-full max-w-sm">
          {children}
        </motion.div>
        <div className="hidden flex-col lg:flex">
          <p className="text-xs font-medium uppercase tracking-[0.08em] text-primary">{title}</p>
          <p className="mt-3 max-w-md text-3xl font-semibold leading-tight tracking-tight">{quote}</p>
          <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.1 }} className="mt-6 h-[420px] [&>img]:character [&>img]:h-full [&>img]:w-auto">
            {image}
          </motion.div>
        </div>
      </div>
    </div>
  );
}
