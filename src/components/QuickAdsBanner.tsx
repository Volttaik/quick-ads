import { cn } from '@/lib/utils';

/** Compact brand lockup used in place of explanatory copy. */
export default function QuickAdsBanner({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center justify-center rounded-large border border-default-200 bg-content1 px-6 py-4', className)}>
      <svg viewBox="0 0 300 72" role="img" aria-label="Quick Ads" className="h-14 w-auto text-foreground">
        <image href="/logo.png" x="0" y="4" width="64" height="64" preserveAspectRatio="xMidYMid meet" />
        <text
          x="80"
          y="47"
          fill="currentColor"
          fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
          fontSize="30"
          fontWeight="700"
          letterSpacing="-1.2"
        >
          quick ads
        </text>
      </svg>
    </div>
  );
}
