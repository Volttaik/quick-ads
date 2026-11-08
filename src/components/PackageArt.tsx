import type { PackageCode } from '@/lib/packages';
import { cn } from '@/lib/utils';

/**
 * Package artwork.
 *
 * A single visual language: warm, abstract, wave-driven compositions built from
 * smooth flowing curves, layered ribbons, organic blobs and fine intersecting
 * lines. The artwork is purely decorative — it does not represent package size,
 * reach or build quality — and each tier has its own distinct composition so
 * the carousel never repeats itself.
 *
 * Shapes use solid, opaque fills over a tinted sky so the art reads clearly on
 * every card and never dissolves into the background. No text is drawn here;
 * names, quantities and prices stay live HTML above the artwork.
 */

type Palette = {
  /** Pale card surface. */
  sky: string;
  /** Main wave body. */
  wave: string;
  /** Second, deeper wave body. */
  deep: string;
  /** Highlight used for small accents. */
  accent: string;
  /** Darkest tone for the front-most shape. */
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

const PALETTES: Record<PackageCode, Palette> = {
  starter: { sky: '#FFF4E8', wave: '#FDBA74', deep: '#FB923C', accent: '#F59E0B', ink: '#C2410C' },
  basic: { sky: '#FFEEDD', wave: '#FED7AA', deep: '#FB923C', accent: '#EA580C', ink: '#B45309' },
  standard: { sky: '#FFE9D2', wave: '#FDBA74', deep: '#F97316', accent: '#C2410C', ink: '#9A3412' },
  growth: { sky: '#FEF1D6', wave: '#FCD34D', deep: '#FBBF24', accent: '#D97706', ink: '#B45309' },
  plus: { sky: '#FFE7D6', wave: '#FCA5A5', deep: '#FB7185', accent: '#F97316', ink: '#9F1239' },
  advanced: { sky: '#FDE7DC', wave: '#FDBA74', deep: '#F97316', accent: '#DC2626', ink: '#9A3412' },
  professional: { sky: '#FDF0DA', wave: '#FCD9A8', deep: '#F59E0B', accent: '#B45309', ink: '#7C2D12' },
  business: { sky: '#FBE3D2', wave: '#FDBA74', deep: '#EA580C', accent: '#F59E0B', ink: '#7C2D12' },
  premium: { sky: '#F9E4C8', wave: '#FBBF24', deep: '#F97316', accent: '#EA580C', ink: '#7C2D12' },
  enterprise: { sky: '#F6DEC6', wave: '#FB923C', deep: '#DC2626', accent: '#FBBF24', ink: '#7C2D12' },
};

function Scene({ code, palette }: { code: PackageCode; palette: Palette }) {
  const { wave, deep, accent, ink } = palette;

  switch (code) {
    // Soft desert dunes with a low sun.
    case 'starter':
      return (
        <g>
          <circle cx="258" cy="30" r="15" fill={accent} />
          <path d="M0 74C52 54 96 88 154 76C214 63 258 44 320 66V120H0Z" fill={wave} />
          <path d="M0 94C64 78 118 104 176 90C236 76 280 84 320 96V120H0Z" fill={ink} />
          <path d="M0 66C56 50 104 80 160 70" fill="none" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1.6" />
        </g>
      );

    // Wide diagonal ribbon bands.
    case 'basic':
      return (
        <g>
          <path d="M0 96C70 78 128 96 192 78C246 63 286 58 320 62V120H0Z" fill={wave} />
          <path d="M0 108C76 90 140 108 206 90C258 76 294 74 320 76V120H0Z" fill={deep} />
          <path d="M-10 58C52 40 108 62 168 44C220 28 272 30 330 44V12C272 -2 218 2 164 18C104 36 48 22 -10 38Z" fill={wave} fillOpacity="0.62" />
          <path d="M-10 44C54 26 112 48 172 30C224 14 276 16 330 30" fill="none" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );

    // Concentric ripples radiating from the lower left.
    case 'standard':
      return (
        <g>
          <path d="M0 82C72 62 132 88 198 72C252 59 288 58 320 66V120H0Z" fill={wave} />
          <path d="M0 102C74 86 142 108 210 94C262 83 292 82 320 88V120H0Z" fill={deep} />
          {[26, 46, 66, 86].map((radius, index) => (
            <circle
              key={radius}
              cx="34"
              cy="118"
              r={radius}
              fill="none"
              stroke={index === 0 ? accent : ink}
              strokeOpacity={0.32 - index * 0.05}
              strokeWidth={index === 0 ? 2.2 : 1.3}
            />
          ))}
          <circle cx="252" cy="34" r="7" fill={accent} fillOpacity="0.9" />
          <circle cx="286" cy="52" r="3.4" fill={ink} fillOpacity="0.55" />
        </g>
      );

    // Rolling hills with a rising sphere.
    case 'growth':
      return (
        <g>
          <circle cx="236" cy="46" r="30" fill={accent} fillOpacity="0.92" />
          <circle cx="236" cy="46" r="44" fill="none" stroke={ink} strokeOpacity="0.18" strokeWidth="1.4" />
          <path d="M0 86C46 66 92 62 138 76C186 91 232 74 282 60C296 56 310 56 320 58V120H0Z" fill={wave} />
          <path d="M0 104C52 88 108 100 160 92C216 84 266 88 320 96V120H0Z" fill={ink} />
          <path d="M96 24C130 14 176 16 206 28" fill="none" stroke={deep} strokeWidth="2" strokeLinecap="round" strokeOpacity="0.8" />
        </g>
      );

    // Interlocking figure-of-eight curves.
    case 'plus':
      return (
        <g>
          <path d="M0 88C48 70 96 78 140 66C186 53 226 46 268 58C294 65 310 72 320 76V120H0Z" fill={wave} />
          <path d="M0 104C58 92 112 100 168 92C222 84 270 88 320 98V120H0Z" fill={deep} />
          <path d="M-8 52C40 24 84 78 132 50C180 22 226 74 274 46C296 33 314 32 330 38" fill="none" stroke={accent} strokeWidth="6" strokeLinecap="round" />
          <path d="M-8 68C40 40 84 94 132 66C180 38 226 90 274 62C296 49 314 48 330 54" fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" strokeOpacity="0.55" />
        </g>
      );

    // Braided parallel lines over a solid sweep.
    case 'advanced':
      return (
        <g>
          <path d="M0 92C60 68 118 96 176 80C230 65 274 62 320 72V120H0Z" fill={wave} />
          {[0, 1, 2, 3].map((line) => (
            <path
              key={line}
              d={`M-10 ${34 + line * 13}C48 ${18 + line * 13} 98 ${58 + line * 13} 154 ${42 + line * 13}C206 ${27 + line * 13} 268 ${36 + line * 13} 330 ${26 + line * 13}`}
              fill="none"
              stroke={line === 0 ? ink : accent}
              strokeOpacity={line === 0 ? 0.8 : 0.5}
              strokeWidth={line === 0 ? 2.4 : 1.5}
              strokeLinecap="round"
            />
          ))}
          <rect x="24" y="90" width="48" height="8" rx="4" fill={deep} fillOpacity="0.9" />
          <rect x="80" y="90" width="26" height="8" rx="4" fill={accent} fillOpacity="0.85" />
        </g>
      );

    // Curved fan of rays from the lower corner.
    case 'professional':
      return (
        <g>
          <path d="M0 78C70 58 136 84 202 70C256 59 292 60 320 66V120H0Z" fill={wave} />
          <path d="M0 100C80 84 150 104 220 92C270 83 298 84 320 90V120H0Z" fill={ink} />
          {[0, 1, 2, 3, 4].map((ray) => {
            const offset = ray * 14;
            return (
              <path
                key={ray}
                d={`M300 120C280 ${92 - offset * 0.2} 244 ${64 - offset} 196 ${40 - offset * 0.55}`}
                fill="none"
                stroke={accent}
                strokeOpacity={0.55 - ray * 0.07}
                strokeWidth={ray === 0 ? 2.6 : 1.4}
                strokeLinecap="round"
              />
            );
          })}
          <circle cx="58" cy="40" r="10" fill={deep} fillOpacity="0.85" />
        </g>
      );

    // Soft dot field under a bold sweeping wave.
    case 'business':
      return (
        <g>
          <path d="M0 84C58 62 116 88 176 72C228 59 276 58 320 68V120H0Z" fill={wave} />
          <path d="M0 104C62 90 126 106 190 96C244 88 284 90 320 98V120H0Z" fill={deep} />
          {Array.from({ length: 6 }).map((_, row) =>
            Array.from({ length: 10 }).map((__, column) => (
              <circle
                key={`${row}-${column}`}
                cx={16 + column * 32}
                cy={20 + row * 12}
                r={row % 2 === 0 ? 1.8 : 1.2}
                fill={ink}
                fillOpacity={0.22}
              />
            )),
          )}
          <path d="M-10 58C56 38 118 62 182 44C234 30 282 34 330 46" fill="none" stroke={accent} strokeWidth="2.6" strokeLinecap="round" />
        </g>
      );

    // Overlapping petal / leaf layers.
    case 'premium':
      return (
        <g>
          <path d="M0 88C56 66 122 92 186 78C240 66 282 66 320 76V120H0Z" fill={wave} />
          {[
            { cx: 74, cy: 58, rx: 52, ry: 24, opacity: 0.85, fill: deep },
            { cx: 152, cy: 42, rx: 50, ry: 22, opacity: 0.62, fill: accent },
            { cx: 236, cy: 54, rx: 54, ry: 24, opacity: 0.8, fill: ink },
          ].map((petal) => (
            <ellipse
              key={`${petal.cx}-${petal.cy}`}
              cx={petal.cx}
              cy={petal.cy}
              rx={petal.rx}
              ry={petal.ry}
              fill={petal.fill}
              fillOpacity={petal.opacity}
              transform={`rotate(-12 ${petal.cx} ${petal.cy})`}
            />
          ))}
          <path d="M0 96C64 84 128 100 194 92C248 85 286 88 320 94V120H0Z" fill={ink} fillOpacity="0.75" />
        </g>
      );

    // Full-width banded waves and a crest.
    default:
      return (
        <g>
          <path d="M0 66C48 50 96 70 148 58C204 45 258 44 320 58V120H0Z" fill={wave} />
          <path d="M0 82C54 66 108 86 164 74C220 62 272 62 320 74V120H0Z" fill={deep} />
          <path d="M0 98C58 86 116 102 176 92C232 82 280 84 320 92V120H0Z" fill={ink} />
          <path d="M-10 52C56 32 120 54 184 38C238 25 288 28 330 40" fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" />
          <circle cx="286" cy="24" r="9" fill={accent} fillOpacity="0.9" />
        </g>
      );
  }
}

export function PackageArt({ code, className }: { code: PackageCode; className?: string }) {
  const palette = PALETTES[code] ?? PALETTES.starter;
  const prefix = `qa-art-${code}`;

  return (
    <svg
      viewBox="0 0 320 120"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className={cn('pointer-events-none absolute inset-0 h-full w-full', className)}
    >
      <defs>
        <linearGradient id={`${prefix}-sky`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.sky} />
          <stop offset="100%" stopColor={palette.wave} stopOpacity="0.45" />
        </linearGradient>
        <radialGradient id={`${prefix}-glow`} cx="72%" cy="18%" r="62%">
          <stop offset="0%" stopColor={palette.accent} stopOpacity="0.28" />
          <stop offset="100%" stopColor={palette.accent} stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="320" height="120" fill={`url(#${prefix}-sky)`} />
      <rect width="320" height="120" fill={`url(#${prefix}-glow)`} />
      <Scene code={code} palette={palette} />
    </svg>
  );
}
