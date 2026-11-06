'use client';

import { ReactNode, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, X } from 'lucide-react';
import Logo from './Logo';
import ThemeToggle from './ThemeToggle';

export type NavLinkItem = { label: string; href: string };

/** Fixed top header with logo, inline links (desktop), actions, and a menu button that opens a dropdown panel. */
export default function SiteHeader({ links, actions }: { links: NavLinkItem[]; actions?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <>
      <header className="fixed inset-x-0 top-0 z-50 border-b border-default-200 bg-background/80 backdrop-blur-lg">
        <div className="bg-dots pointer-events-none absolute inset-0 opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
        <div className="relative mx-auto flex h-16 max-w-7xl items-center gap-3 px-6">
          <Logo />
          <nav className="ml-8 hidden items-center gap-7 md:flex">
            {links.map((l) => <a key={l.href} href={l.href} className="text-sm text-default-600 transition-colors hover:text-foreground">{l.label}</a>)}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            {actions}
            <button onClick={() => setOpen((o) => !o)} aria-label="Menu" aria-expanded={open} className="grid h-9 w-9 place-items-center rounded-full border border-default-200 bg-background text-foreground transition-colors hover:bg-default-100">
              {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <AnimatePresence>
          {open && (
            <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18 }}
              className="absolute right-4 top-[calc(100%+8px)] w-64 overflow-hidden rounded-large border border-default-200 bg-background p-1.5 shadow-large sm:right-6">
              {links.map((l) =>
                l.href.startsWith('/')
                  ? <Link key={l.href} href={l.href} className="flex items-center justify-between rounded-medium px-3 py-2.5 text-sm hover:bg-default-100">{l.label}</Link>
                  : <a key={l.href} href={l.href} onClick={() => setOpen(false)} className="flex items-center justify-between rounded-medium px-3 py-2.5 text-sm hover:bg-default-100">{l.label}</a>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </header>
      {open && <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />}
      <div className="h-16" />
    </>
  );
}
