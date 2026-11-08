import type { PackageCode } from '@/lib/packages';
import { cn } from '@/lib/utils';

/**
 * Package artwork.
 *
 * Two elements only, on every card: one flowing wave band in a single colour,
 * and a globe sitting above it. The globe grows with the package tier, so a
 * glance at the carousel shows which package reaches further.
 *
 * Deliberately absent: floating shapes, stars, dots, ribbons and any other
 * decoration. Text is never drawn here — names, quantities and prices stay live
 * HTML below the artwork, so the globe can never cover them.
 */

type Palette = {
  /** Pale card surface. */
  sky: string;
  /** The one wave colour used by this design. */
  wave: string;
  /** Deeper shade of the same wave colour, for the globe outline. */
  ink: string;
};

export const PACKAGE_TINTS: Record<PackageCode, string> = {
  starter: '#FFF4E8',
  basic: '#FFEEDD',
  standard: '#FFE9D2',
  growth: '#FEF1D6',
  plus: '#FFE7D6',
  advanced: '#FDE7DC',
  professional: '#FDF0DA',
  business: '#FBE3D2',
  premium: '#F9E4C8',
  enterprise: '#F6DEC6',
};

/**
 * One hue per design. Waves, the sky gradient and the globe outline are all
 * derived from it, so a card never mixes unrelated colours.
 */
const PALETTES: Record<PackageCode, Palette> = {
  starter: { sky: '#FFF4E8', wave: '#FB923C', ink: '#9A3412' },
  basic: { sky: '#FFEEDD', wave: '#F97316', ink: '#9A3412' },
  standard: { sky: '#FFE9D2', wave: '#F59E0B', ink: '#92400E' },
  growth: { sky: '#FEF1D6', wave: '#FBBF24', ink: '#92400E' },
  plus: { sky: '#FFE7D6', wave: '#F2661B', ink: '#9A3412' },
  advanced: { sky: '#FDE7DC', wave: '#EA580C', ink: '#7C2D12' },
  professional: { sky: '#FDF0DA', wave: '#D97706', ink: '#78350F' },
  business: { sky: '#FBE3D2', wave: '#C2410C', ink: '#7C2D12' },
  premium: { sky: '#F9E4C8', wave: '#B45309', ink: '#78350F' },
  enterprise: { sky: '#F6DEC6', wave: '#9A3412', ink: '#5C1A0B' },
};

/** 1-based package position, used only to size the globe. */
const TIER_OF: Record<PackageCode, number> = {
  starter: 1,
  basic: 2,
  standard: 3,
  growth: 4,
  plus: 5,
  advanced: 6,
  professional: 7,
  business: 8,
  premium: 9,
  enterprise: 10,
};

/** Globe radius grows from 15 to 33 between the smallest and largest package. */
function globeRadius(tier: number) {
  return 13 + tier * 2;
}

/**
 * A stylized globe: shaded sphere, clean meridian and latitude curves, a soft
 * contact shadow and a single highlight. Not a map — just enough geometry for
 * the shape to read instantly at card size.
 */
function Globe({ cx, cy, r, palette, id }: { cx: number; cy: number; r: number; palette: Palette; id: string }) {
  const grid = palette.ink;
  const latitudes = [-0.52, 0, 0.52];
  return (
    <g>
      <defs>
        <radialGradient id={`${id}-sphere`} cx="34%" cy="26%" r="82%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
          <stop offset="46%" stopColor={palette.sky} />
          <stop offset="82%" stopColor={palette.wave} />
          <stop offset="100%" stopColor={palette.ink} />
        </radialGradient>
        <clipPath id={`${id}-clip`}>
          <circle cx={cx} cy={cy} r={r} />
        </clipPath>
      </defs>

      {/* Contact shadow keeps the globe anchored instead of floating. */}
      <ellipse cx={cx} cy={cy + r * 0.96} rx={r * 0.86} ry={r * 0.16} fill={palette.ink} fillOpacity="0.18" />

      <circle cx={cx} cy={cy} r={r} fill={`url(#${id}-sphere)`} />

      <g clipPath={`url(#${id}-clip)`} fill="none" stroke={grid} strokeLinecap="round">
        {/* Longitude */}
        <line x1={cx} y1={cy - r} x2={cx} y2={cy + r} strokeOpacity="0.4" strokeWidth={r * 0.05} />
        <ellipse cx={cx} cy={cy} rx={r * 0.4} ry={r} strokeOpacity="0.34" strokeWidth={r * 0.045} />
        <ellipse cx={cx} cy={cy} rx={r * 0.74} ry={r} strokeOpacity="0.26" strokeWidth={r * 0.04} />
        {/* Latitude: shallow arcs, so they read as curves on a sphere. */}
        {latitudes.map((offset) => {
          const y = cy + offset * r * 0.9;
          const halfWidth = Math.sqrt(Math.max(0, 1 - (offset * 0.9) ** 2)) * r;
          return (
            <path
              key={offset}
              d={`M${cx - halfWidth} ${y} Q${cx} ${y + halfWidth * 0.22} ${cx + halfWidth} ${y}`}
              strokeOpacity={offset === 0 ? 0.34 : 0.24}
              strokeWidth={r * 0.045}
            />
          );
        })}
      </g>

      {/* Rim and highlight. */}
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={palette.ink} strokeOpacity="0.3" strokeWidth={Math.max(0.8, r * 0.035)} />
      <ellipse
        cx={cx - r * 0.3}
        cy={cy - r * 0.36}
        rx={r * 0.34}
        ry={r * 0.2}
        fill="#FFFFFF"
        fillOpacity="0.32"
        transform={`rotate(-32 ${cx - r * 0.3} ${cy - r * 0.36})`}
      />
    </g>
  );
}

export function PackageArt({ code, className }: { code: PackageCode; className?: string }) {
  const palette = PALETTES[code] ?? PALETTES.starter;
  const tier = TIER_OF[code] ?? 1;
  const prefix = `qa-art-${code}`;
  const radius = globeRadius(tier);
  // The globe stays clear of the tier badge (top left) and the selection tick
  // (top right) at every size.
  const cx = 198;
  const cy = 60;

  return (
    <svg
      viewBox="0 0 320 120"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className={cn('pointer-events-none absolute inset-0 h-full w-full', className)}
    >
      <defs>
        <linearGradient id={`${prefix}-sky`} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0%" stopColor={palette.sky} />
          <stop offset="100%" stopColor={palette.wave} stopOpacity="0.22" />
        </linearGradient>
      </defs>

      <rect width="320" height="120" fill={`url(#${prefix}-sky)`} />

      {/* Back wave: the same colour, softened. */}
      <path
        d="M0 78C44 62 92 88 142 74C192 60 246 84 320 66V120H0Z"
        fill={palette.wave}
        fillOpacity="0.55"
      />

      <Globe cx={cx} cy={cy} r={radius} palette={palette} id={prefix} />

      {/* Front wave: same colour at full strength. */}
      <path d="M0 96C56 82 112 104 168 92C224 80 274 96 320 84V120H0Z" fill={palette.wave} />
      <path
        d="M0 96C56 82 112 104 168 92C224 80 274 96 320 84"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.34"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
