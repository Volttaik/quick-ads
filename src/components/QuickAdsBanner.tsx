import { cn } from '@/lib/utils';

/**
 * Brand graphic shown where the old "how distribution works" copy lived.
 * Pure vector: orange field, speech-bubble/play mark and the "quick ads"
 * wordmark. No external image or raster asset is used.
 */
export default function QuickAdsBanner({ className }: { className?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-large', className)}>
      <svg viewBox="0 0 720 180" role="img" aria-label="Quick Ads" className="h-auto w-full">
        <defs>
          <linearGradient id="qaBannerBg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ff8a3d" />
            <stop offset="100%" stopColor="#ea550e" />
          </linearGradient>
          <linearGradient id="qaBannerPlay" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ff9448" />
            <stop offset="100%" stopColor="#e2550c" />
          </linearGradient>
        </defs>

        <rect width="720" height="180" rx="24" fill="url(#qaBannerBg)" />
        <circle cx="652" cy="10" r="120" fill="#ffffff" opacity="0.08" />
        <circle cx="652" cy="10" r="76" fill="#ffffff" opacity="0.07" />
        <circle cx="48" cy="190" r="78" fill="#ffffff" opacity="0.07" />

        <g transform="translate(52 22)">
          <path
            d="M72 0C32 0 6 24 6 58c0 30 20 52 48 58l-14 22c-2 4 3 8 6 5l28-24c34-2 60-27 60-61C134 24 110 0 72 0Z"
            fill="#ffffff"
          />
          <path
            d="M56 38 102 63 56 88Z"
            fill="url(#qaBannerPlay)"
            stroke="url(#qaBannerPlay)"
            strokeWidth="10"
            strokeLinejoin="round"
          />
        </g>

        <text
          x="210"
          y="105"
          fill="#ffffff"
          fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
          fontSize="62"
          fontWeight="800"
          letterSpacing="-2.4"
        >
          quick ads
        </text>
        <rect x="212" y="123" width="56" height="6" rx="3" fill="#ffffff" opacity="0.55" />
      </svg>
    </div>
  );
}
