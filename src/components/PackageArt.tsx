import type { PackageCode } from '@/lib/packages';
import { cn } from '@/lib/utils';

/**
 * Lightweight, decorative campaign artwork. The three illustrations share one
 * visual language (warm arcs, nodes and soft gradients) but each communicates
 * a different scale: a single focused ring, widening growth, then a radial
 * network. They are purely decorative and never cover the card text.
 */
export function PackageArt({ code, className }: { code: PackageCode; className?: string }) {
  const prefix = `qa-${code}`;

  return (
    <svg
      viewBox="0 0 340 190"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className={cn('pointer-events-none absolute inset-0 h-full w-full', className)}
    >
      <defs>
        <linearGradient id={`${prefix}-warm`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f97316" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#fbbf24" stopOpacity="0.12" />
        </linearGradient>
        <linearGradient id={`${prefix}-line`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fb923c" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.05" />
        </linearGradient>
        <radialGradient id={`${prefix}-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fdba74" stopOpacity="0.38" />
          <stop offset="100%" stopColor="#fdba74" stopOpacity="0" />
        </radialGradient>
      </defs>

      {code === 'small' && (
        <g>
          <circle cx="292" cy="136" r="92" fill={`url(#${prefix}-glow)`} />
          <circle cx="292" cy="136" r="62" fill="none" stroke={`url(#${prefix}-line)`} strokeWidth="1.2" />
          <circle cx="292" cy="136" r="42" fill="none" stroke="#fb923c" strokeOpacity="0.22" strokeWidth="1" />
          <circle cx="292" cy="136" r="20" fill={`url(#${prefix}-warm)`} />
          <circle cx="230" cy="102" r="3" fill="#f97316" fillOpacity="0.4" />
          <circle cx="260" cy="66" r="2" fill="#fb923c" fillOpacity="0.4" />
          <path d="M216 170c22-22 44-32 78-34" fill="none" stroke="#fb923c" strokeOpacity="0.22" strokeWidth="1.1" strokeLinecap="round" />
          <path d="M252 190c26-22 46-30 78-32" fill="none" stroke="#f59e0b" strokeOpacity="0.16" strokeWidth="1" strokeLinecap="round" />
        </g>
      )}

      {code === 'medium' && (
        <g>
          <circle cx="286" cy="122" r="104" fill={`url(#${prefix}-glow)`} />
          <path d="M186 166c36-12 66-36 90-72" fill="none" stroke={`url(#${prefix}-line)`} strokeWidth="1.4" strokeLinecap="round" />
          <path d="M170 190c48-16 84-48 112-94" fill="none" stroke="#fb923c" strokeOpacity="0.2" strokeWidth="1.1" strokeLinecap="round" />
          <path d="M204 142c24-10 44-28 60-54" fill="none" stroke="#fbbf24" strokeOpacity="0.3" strokeWidth="1.1" strokeLinecap="round" />
          <rect x="206" y="126" width="16" height="28" rx="4" fill="#fdba74" fillOpacity="0.35" />
          <rect x="234" y="106" width="16" height="48" rx="4" fill="#fb923c" fillOpacity="0.3" />
          <rect x="262" y="82" width="16" height="72" rx="4" fill={`url(#${prefix}-warm)`} />
          <circle cx="218" cy="116" r="3.5" fill="#f97316" fillOpacity="0.5" />
          <circle cx="246" cy="96" r="3.5" fill="#f97316" fillOpacity="0.5" />
          <circle cx="274" cy="72" r="3.5" fill="#f97316" fillOpacity="0.55" />
          <circle cx="300" cy="60" r="2" fill="#fb923c" fillOpacity="0.45" />
          <circle cx="316" cy="86" r="2" fill="#f59e0b" fillOpacity="0.4" />
          <path d="M286 162c18-4 32-14 42-30" fill="none" stroke="#fb923c" strokeOpacity="0.18" strokeWidth="1" strokeLinecap="round" />
        </g>
      )}

      {code === 'mega' && (
        <g>
          <circle cx="282" cy="108" r="120" fill={`url(#${prefix}-glow)`} />
          <circle cx="282" cy="108" r="78" fill="none" stroke="#fb923c" strokeOpacity="0.18" strokeWidth="1" />
          <circle cx="282" cy="108" r="54" fill="none" stroke="#f97316" strokeOpacity="0.24" strokeWidth="1.1" />
          <circle cx="282" cy="108" r="30" fill={`url(#${prefix}-warm)`} />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => {
            const radians = (angle * Math.PI) / 180;
            return (
              <line
                key={angle}
                x1={282 + Math.cos(radians) * 34}
                y1={108 + Math.sin(radians) * 34}
                x2={282 + Math.cos(radians) * 82}
                y2={108 + Math.sin(radians) * 82}
                stroke={`url(#${prefix}-line)`}
                strokeWidth="1"
                strokeLinecap="round"
              />
            );
          })}
          {[
            [224, 44], [332, 52], [350, 118], [320, 174],
            [244, 172], [198, 128], [208, 78], [282, 108],
          ].map(([cx, cy], index) => (
            <circle
              key={`${cx}-${cy}`}
              cx={cx}
              cy={cy}
              r={index === 7 ? 4 : 2.6}
              fill={index % 2 === 0 ? '#f97316' : '#fbbf24'}
              fillOpacity={index === 7 ? 0.55 : 0.42}
            />
          ))}
          <path d="M170 184c38-18 70-44 96-80" fill="none" stroke="#fb923c" strokeOpacity="0.16" strokeWidth="1" strokeLinecap="round" />
          <path d="M186 52c30 6 56 22 74 46" fill="none" stroke="#f59e0b" strokeOpacity="0.16" strokeWidth="1" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}
