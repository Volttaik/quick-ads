'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { Home, Compass, Plus, Megaphone, User, Menu, Bell, BarChart3, Star, Wallet, Settings, HelpCircle, LogOut, Users, ShieldCheck } from 'lucide-react';
import { Avatar, Badge, Button, Dropdown, DropdownItem, DropdownMenu, DropdownSection, DropdownTrigger } from '@heroui/react';
import { cn } from '@/lib/utils';
import Logo from './Logo';
import ThemeToggle from './ThemeToggle';
import { useStore } from '@/lib/store';

const primary = [
  { href: '/app', icon: Home, label: 'Home', exact: true },
  { href: '/app/explore', icon: Compass, label: 'Explore' },
  { href: '/app/create', icon: Plus, label: 'Create' },
  { href: '/app/ads', icon: Megaphone, label: 'My ads' },
  { href: '/app/profile', icon: User, label: 'Profile' },
];
const side = [
  { href: '/app/analytics', icon: BarChart3, label: 'Analytics' },
  { href: '/app/reviews', icon: Star, label: 'Reviews' },
  { href: '/app/wallet', icon: Wallet, label: 'Wallet & billing' },
  { href: '/app/notifications', icon: Bell, label: 'Notifications' },
  { href: '/app/settings', icon: Settings, label: 'Settings' },
  { href: '/app/help', icon: HelpCircle, label: 'Help center' },
  { href: '/app/contacts', icon: Users, label: 'Contacts' },
  { href: '/app/contacts/directory', icon: ShieldCheck, label: 'Network directory', adminOnly: true },
];

function isActive(pathname: string, href: string, exact = false) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { profile, notifications, logout } = useStore();
  const router = useRouter();
  const pathname = usePathname();
  const unread = notifications.filter((notification) => !notification.read).length;
  const menuItems = side.filter((item) => !item.adminOnly || profile.isAdmin);
  const signOut = async () => {
    await logout();
  };

  return (
    <div className="relative min-h-screen bg-background pb-24 md:pb-10">
      <div className="bg-dots pointer-events-none fixed inset-x-0 top-0 h-[420px] [mask-image:linear-gradient(to_bottom,black,transparent)]" />
      <header className="sticky top-0 z-40 border-b border-default-200 bg-background/80 backdrop-blur-lg dark:shadow-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 md:px-6">
          <Dropdown placement="bottom-start">
            <DropdownTrigger><Button isIconOnly variant="light" size="sm" aria-label="Open menu"><Menu className="h-5 w-5" /></Button></DropdownTrigger>
            <DropdownMenu aria-label="Workspace menu" onAction={(key) => (key === 'logout' ? void signOut() : router.push(String(key)))}>
              <DropdownSection title="Workspace" showDivider items={menuItems}>
                {(item) => <DropdownItem key={item.href} startContent={<item.icon className="h-4 w-4" />} className={isActive(pathname, item.href) ? 'text-primary' : ''}>{item.label}</DropdownItem>}
              </DropdownSection>
              <DropdownItem key="logout" color="danger" className="text-danger" startContent={<LogOut className="h-4 w-4" />}>Log out</DropdownItem>
            </DropdownMenu>
          </Dropdown>
          <Logo to="/app" />
          <nav className="ml-6 hidden items-center gap-1 md:flex">
            {primary.map((item) => (
              <Link key={item.href} href={item.href} className={cn('rounded-medium px-3 py-1.5 text-sm transition-colors', isActive(pathname, item.href, item.exact) ? 'bg-default-100 font-medium text-foreground' : 'text-default-500 hover:text-foreground')}>{item.label}</Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Button isIconOnly variant="light" size="sm" onPress={() => router.push('/app/notifications')} aria-label="Notifications">
              <Badge content={unread || undefined} color="primary" size="sm" isInvisible={!unread}><Bell className="h-5 w-5" /></Badge>
            </Button>
            <Dropdown placement="bottom-end">
              <DropdownTrigger><Avatar as="button" size="sm" src={profile.avatar || undefined} name={profile.name} className="bg-orange-50" /></DropdownTrigger>
              <DropdownMenu aria-label="Account" onAction={(key) => (key === 'logout' ? void signOut() : router.push(String(key)))}>
                <DropdownItem key="/app/profile" description={profile.email}>{profile.name}</DropdownItem>
                <DropdownItem key="/app/settings">Settings</DropdownItem>
                <DropdownItem key="logout" color="danger" className="text-danger">Log out</DropdownItem>
              </DropdownMenu>
            </Dropdown>
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-6xl px-4 py-6 md:px-6 md:py-8">
        {/*
          The App Router owns route rendering. Content is rendered directly:
          wrapping it in an opacity-based enter animation (or an
          AnimatePresence exit gate) makes the whole page depend on a client
          animation committed after navigation. If that animation is
          interrupted the outgoing/incoming page can stay at opacity 0 and
          every later navigation looks blank until a hard reload.

          The key only restarts a CSS-only fade. The base state is fully
          visible, so even with animations disabled (or JS interrupted) the
          page still renders.
        */}
        <div key={pathname} className="route-fade">
          {children}
        </div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-default-200 bg-background/90 backdrop-blur-lg dark:shadow-[0_-10px_28px_-18px_rgba(0,0,0,0.9)] md:hidden">
        <div className="mx-auto grid h-16 max-w-md grid-cols-5">
          {primary.map((item) => (
            <Link key={item.href} href={item.href} className={cn('flex flex-col items-center justify-center gap-1 text-[11px]', isActive(pathname, item.href, item.exact) ? 'font-medium text-primary' : 'text-default-500')}>
              {item.label === 'Create' ? <span className="grid h-9 w-9 place-items-center rounded-medium bg-primary text-white"><Plus className="h-5 w-5" /></span> : <><item.icon className="h-5 w-5" />{item.label}</>}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
