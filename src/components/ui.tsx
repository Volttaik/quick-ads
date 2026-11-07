import { ReactNode } from 'react';
import Link from 'next/link';
import { Card, CardBody, CardHeader, Chip } from '@heroui/react';
import { Star, Play, Send } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import type { Ad, AdStatus, SubmissionDestination, SubmissionSummary } from '@/lib/types';
import { compact } from '@/lib/store';

export function PageHeader({ eyebrow, title, subtitle, image, actions }: { eyebrow?: string; title: string; subtitle?: string; image?: ReactNode; actions?: ReactNode }) {
  return (
    <section className="relative flex items-end justify-between gap-6 border-b border-default-200">
      <div className="max-w-xl pb-8 pt-2">
        {eyebrow && <p className="text-xs font-medium uppercase tracking-[0.08em] text-primary">{eyebrow}</p>}
        <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-foreground md:text-4xl">{title}</h1>
        {subtitle && <p className="mt-2 text-sm text-default-500 md:text-[15px]">{subtitle}</p>}
        {actions && <div className="mt-5 flex flex-wrap gap-2">{actions}</div>}
      </div>
      {image && <div className="hidden h-44 shrink-0 sm:block md:h-56 [&>img]:character [&>img]:h-full [&>img]:w-auto">{image}</div>}
    </section>
  );
}

export function StatCard({ icon, label, value, delta }: { icon: ReactNode; label: string; value: string; delta?: string }) {
  return (
    <div className="flex flex-col gap-2 border-l-2 border-primary/30 pl-4">
      <div className="flex items-center gap-2 text-default-500"><span className="[&>svg]:h-4 [&>svg]:w-4">{icon}</span><span className="text-sm">{label}</span></div>
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-semibold tracking-tight">{value}</span>
        {delta && <span className="text-xs font-medium text-success-600">{delta}</span>}
      </div>
    </div>
  );
}

const statusColor: Record<AdStatus, 'success' | 'warning' | 'primary' | 'default' | 'danger'> = {
  draft: 'default', pending: 'primary', processing: 'warning',
  published: 'success', failed: 'danger', cancelled: 'default',
};
export function StatusChip({ status }: { status: AdStatus }) {
  return <Chip size="sm" variant="flat" color={statusColor[status]} className="capitalize">{status}</Chip>;
}

export function Thumb({ ad, className, fit = 'cover' }: { ad: Ad; className?: string; fit?: 'cover' | 'contain' }) {
  return (
    <div className={cn('relative flex items-end justify-center overflow-hidden bg-gradient-to-b from-orange-50 to-default-100', className)}>
      {ad.mediaUrl && ad.mediaType === 'video' ? (
        <video src={ad.mediaUrl} muted playsInline preload="metadata" className={cn('h-full w-full', fit === 'contain' ? 'object-contain' : 'object-cover')} />
      ) : (
        <img
          src={ad.thumbnail}
          alt={ad.title}
          className={cn(ad.mediaUrl ? cn('h-full w-full', fit === 'contain' ? 'object-contain' : 'object-cover') : 'character h-[92%] w-auto')}
        />
      )}
      {ad.mediaType === 'video' && <span className="absolute left-2.5 top-2.5 grid h-7 w-7 place-items-center rounded-full bg-foreground/80 text-background"><Play className="h-3 w-3 fill-current" /></span>}
    </div>
  );
}

export function AdCard({ ad }: { ad: Ad }) {
  return (
    <motion.div whileHover={{ y: -3 }} transition={{ duration: 0.2 }}>
      <Card as={Link} href={`/app/ads/${ad.id}`} shadow="none" className="block border border-default-200 transition-shadow hover:shadow-medium">
        <Thumb ad={ad} className="aspect-[4/3]" />
        <CardBody className="gap-1 p-4">
          <div className="flex items-center justify-between"><span className="text-xs text-default-500">{ad.submittedAt ? new Date(ad.submittedAt).toLocaleDateString() : 'Not submitted'}</span><StatusChip status={ad.submissionStatus} /></div>
          <p className="truncate font-medium">{ad.title}</p>
          <p className="line-clamp-2 text-sm text-default-500">{ad.message}</p>
          <div className="mt-2 flex gap-4 text-xs text-default-500">
            <span className="flex items-center gap-1"><Send className="h-3.5 w-3.5" />{compact(ad.sentCount)} sent</span>
            {ad.reachedCount > 0 && <span className="ml-auto">{compact(ad.reachedCount)} reached</span>}
          </div>
        </CardBody>
      </Card>
    </motion.div>
  );
}

export function DistributionStats({ summary }: { summary: SubmissionSummary }) {
  const destinations: SubmissionDestination[] = summary.destinations || [];
  if (destinations.length === 0) {
    return <p className="mt-3 py-8 text-center text-sm text-default-500">No distribution records yet.</p>;
  }
  return (
    <div className="mt-3 flex flex-col divide-y divide-default-100">
      {destinations.map((destination, index) => (
        <div key={`${destination.address}-${index}`} className="flex flex-wrap items-center gap-2 py-2 text-sm">
          <span className="capitalize text-default-500">{destination.type}</span>
          <span className="truncate font-medium">{destination.address}</span>
          <Chip
            size="sm"
            variant="flat"
            color={destination.status === 'failed' ? 'danger' : destination.status === 'skipped' ? 'default' : 'success'}
            className="ml-auto capitalize"
          >
            {destination.status}
          </Chip>
          {destination.error && <p className="w-full text-xs text-danger-500">{destination.error}</p>}
        </div>
      ))}
    </div>
  );
}

export function Stars({ value, size = 'h-4 w-4' }: { value: number; size?: string }) {
  return <div className="flex gap-0.5">{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={cn(size, i <= Math.round(value) ? 'fill-warning text-warning' : 'text-default-300')} />)}</div>;
}

export function Panel({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card shadow="none" className={cn('border border-default-200', className)}>
      {title && <CardHeader className="flex items-center justify-between px-5 pt-5 pb-0"><h2 className="text-[15px] font-semibold">{title}</h2>{action}</CardHeader>}
      <CardBody className="p-5">{children}</CardBody>
    </Card>
  );
}

export function FadeIn({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay, ease: 'easeOut' }}>{children}</motion.div>;
}
