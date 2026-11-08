import type { PackageCode } from '@/lib/packages';
import { cn } from '@/lib/utils';

/**
 * Decorative package artwork. Each tier gets its own palette, wave rhythm and
 * accent pattern, built from the same layered-curve language so the selector
 * reads as one designed collection rather than ten unrelated illustrations.
 *
 * The artwork is intentionally abstract: flowing bands, a soft sun and fine
 * contour lines. It never carries text and is clipped by the card surface.
 */

export const PACKAGE_TINTS: Record<PackageCode, string> = {
  starter: '#FFF7ED',
  basic: '#FFEDD5',
  standard: '#FFE8CE',
  growth: '#FEF3C7',
  plus: '#FFE7D1',
  advanced: '#FDE8D7',
  professional: '#FEF0C7',
  business: '#FCE0CE',
  premium: '#FBE3BC',
  enterprise: '#F7DCC2',
};

type Scene = {
  tint: string;
  /** Deep ink used for the lowest, most solid band. */
  ink: string;
  /** Mid tone for the layered curves. */
  wave: string;
  /** Highlight used by the sun and small accents. */
  light: string;
  base: number;
  amplitude: number;
  phase: number;
  variant: number;
};

const SCENES: Record<PackageCode, Scene> = {
  starter: { tint: PACKAGE_TINTS.starter, ink: '#C2410C', wave: '#FB923C', light: '#FDBA74', base: 78, amplitude: 11, phase: 10, variant: 0 },
  basic: { tint: PACKAGE_TINTS.basic, ink: '#9A3412', wave: '#F97316', light: '#FDBA74', base: 70, amplitude: 14, phase: 70, variant: 1 },
  standard: { tint: PACKAGE_TINTS.standard, ink: '#B45309', wave: '#F59E0B', light: '#FCD34D', base: 84, amplitude: 10, phase: 130, variant: 2 },
  growth: { tint: PACKAGE_TINTS.growth, ink: '#A16207', wave: '#EAB308', light: '#FDE047', base: 74, amplitude: 15, phase: 190, variant: 3 },
  plus: { tint: PACKAGE_TINTS.plus, ink: '#9A3412', wave: '#FB7185', light: '#FDA4AF', base: 80, amplitude: 12, phase: 250, variant: 4 },
  advanced: { tint: PACKAGE_TINTS.advanced, ink: '#7C2D12', wave: '#F97316', light: '#FDBA74', base: 68, amplitude: 16, phase: 310, variant: 5 },
  professional: { tint: PACKAGE_TINTS.professional, ink: '#854D0E', wave: '#FACC15', light: '#FEF08A', base: 86, amplitude: 9, phase: 370, variant: 6 },
  business: { tint: PACKAGE_TINTS.business, ink: '#7C2D12', wave: '#EA580C', light: '#FDBA74', base: 72, amplitude: 13, phase: 430, variant: 7 },
  premium: { tint: PACKAGE_TINTS.premium, ink: '#78350F', wave: '#D97706', light: '#FBBF24', base: 82, amplitude: 12, phase: 490, variant: 8 },
  enterprise: { tint: PACKAGE_TINTS.enterprise, ink: '#431407', wave: '#C2410C', light: '#F59E0B', base: 66, amplitude: 17, phase: 550, variant: 9 },
};

/** Two-decimal coordinates keep server and client path strings identical. */
function coord(value: number) {
  return Math.round(value * 100) / 100;
}

/** A smooth cubic band across the full width, closed at the bottom. */
function wavePath(base: number, amplitude: number, phase: number) {
  let path = `M0 ${coord(base + Math.sin(phase / 42) * amplitude)}`;
  for (let x = 0; x < 240; x += 40) {
    const start = base + Math.sin((x + phase) / 42) * amplitude;
    const end = base + Math.sin((x + 40 + phase) / 42) * amplitude;
    const c1y = start + Math.cos((x + phase) / 30) * amplitude * 0.95;
    const c2y = end - Math.sin((x + phase) / 36) * amplitude * 0.8;
    path += ` C ${x + 14} ${coord(c1y)}, ${x + 26} ${coord(c2y)}, ${x + 40} ${coord(end)}`;
  }
  return `${path} L240 132 L0 132 Z`;
}

function contourPath(base: number, amplitude: number, phase: number) {
  let path = `M0 ${coord(base + Math.sin(phase / 42) * amplitude)}`;
  for (let x = 0; x < 240; x += 40) {
    const start = base + Math.sin((x + phase) / 42) * amplitude;
    const end = base + Math.sin((x + 40 + phase) / 42) * amplitude;
    const c1y = start + Math.cos((x + phase) / 30) * amplitude * 0.95;
    const c2y = end - Math.sin((x + phase) / 36) * amplitude * 0.8;
    path += ` C ${x + 14} ${coord(c1y)}, ${x + 26} ${coord(c2y)}, ${x + 40} ${coord(end)}`;
  }
  return path;
}

function Pattern({ variant, ink, light }: { variant: number; ink: string; light: string }) {
  if (variant % 4 === 0) {
    // Concentric contour rings opening from the left edge.
    return (
      <g fill="none" stroke={ink} strokeWidth="0.9" opacity="0.28">
        {[18, 30, 42, 54].map((radius) => (
          <circle key={radius} cx="8" cy="90" r={radius} />
        ))}
      </g>
    );
  }
  if (variant % 4 === 1) {
    // Fine diagonal hatching in the upper-right corner.
    return (
      <g stroke={ink} strokeWidth="0.8" opacity="0.22">
        {Array.from({ length: 7 }).map((_, index) => (
          <line key={index} x1={160 + index * 12} y1="4" x2={116 + index * 12} y2="70" />
        ))}
      </g>
    );
  }
  if (variant % 4 === 2) {
    // A soft dot field, laid out on a deliberate grid.
    return (
      <g fill={ink} opacity="0.24">
        {Array.from({ length: 5 }).map((_, row) =>
          Array.from({ length: 7 }).map((__, column) => (
            <circle key={`${row}-${column}`} cx={122 + column * 17} cy={10 + row * 12} r="1.15" />
          )),
        )}
        <circle cx="40" cy="26" r="2.2" fill={light} opacity="0.9" />
      </g>
    );
  }
  // Overlapping arcs that echo the larger waves.
  return (
    <g fill="none" stroke={ink} strokeWidth="1" opacity="0.24">
      <path d="M120 72c0-30 22-54 50-54s50 24 50 54" />
      <path d="M136 72c0-22 16-40 34-40s34 18 34 40" />
      <path d="M152 72c0-14 8-26 18-26s18 12 18 26" />
    </g>
  );
}

export function PackageArt({ code, className }: { code: PackageCode; className?: string }) {
  const scene = SCENES[code] ?? SCENES.starter;
  const prefix = `qa-wave-${code}`;
  const wave = scene.base;

  return (
    <svg
      viewBox="0 0 240 120"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className={cn('pointer-events-none absolute inset-0 h-full w-full', className)}
    >
      <defs>
        <linearGradient id={`${prefix}-surface`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.9" />
          <stop offset="100%" stopColor={scene.tint} stopOpacity="1" />
        </linearGradient>
        <radialGradient id={`${prefix}-sun`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={scene.light} stopOpacity="0.95" />
          <stop offset="100%" stopColor={scene.light} stopOpacity="0.2" />
        </radialGradient>
        <linearGradient id={`${prefix}-deep`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={scene.wave} stopOpacity="0.75" />
          <stop offset="100%" stopColor={scene.ink} stopOpacity="0.95" />
        </linearGradient>
        <clipPath id={`${prefix}-clip`}>
          <rect width="240" height="120" />
        </clipPath>
      </defs>

      <g clipPath={`url(#${prefix}-clip)`}>
        <rect width="240" height="120" fill={`url(#${prefix}-surface)`} />
        <circle cx={variantX(scene.variant)} cy="22" r="38" fill={`url(#${prefix}-sun)`} />
        <circle cx={variantX(scene.variant)} cy="22" r="22" fill={scene.light} fillOpacity="0.7" />

        <Pattern variant={scene.variant} ink={scene.ink} light={scene.light} />

        {/* Back band: a pale, wide sweep. */}
        <path d={wavePath(wave - 26, scene.amplitude * 0.8, scene.phase + 30)} fill={scene.wave} fillOpacity="0.2" />
        {/* Middle bands stack in tone rather than transparency noise. */}
        <path d={wavePath(wave - 14, scene.amplitude * 1.05, scene.phase + 12)} fill={scene.wave} fillOpacity="0.42" />
        <path d={wavePath(wave - 3, scene.amplitude, scene.phase - 8)} fill={`url(#${prefix}-deep)`} fillOpacity="0.82" />
        <path d={wavePath(wave + 14, scene.amplitude * 0.75, scene.phase + 48)} fill={scene.ink} fillOpacity="0.9" />

        {/* Fine contours catch the light across the bands. */}
        <path
          d={contourPath(wave - 9, scene.amplitude, scene.phase)}
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1"
          strokeOpacity="0.5"
          strokeLinecap="round"
        />
        <path
          d={contourPath(wave + 5, scene.amplitude * 0.9, scene.phase + 18)}
          fill="none"
          stroke={scene.light}
          strokeWidth="0.8"
          strokeOpacity="0.6"
          strokeLinecap="round"
        />

        {/* Small, anchored accents keep the composition intentional. */}
        <circle cx={accentX(scene.variant)} cy={accentY(scene.variant)} r="3.4" fill={scene.light} fillOpacity="0.95" />
        <circle cx={accentX(scene.variant)} cy={accentY(scene.variant)} r="7.5" fill="none" stroke={scene.light} strokeWidth="0.9" strokeOpacity="0.65" />
      </g>
    </svg>
  );
}

function variantX(variant: number) {
  return [186, 54, 176, 66, 190, 48, 182, 58, 194, 44][variant % 10];
}

function accentX(variant: number) {
  return [28, 210, 30, 204, 36, 212, 24, 208, 32, 200][variant % 10];
}

function accentY(variant: number) {
  return [54, 46, 58, 40, 50, 60, 44, 56, 48, 38][variant % 10];
}
