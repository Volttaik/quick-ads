import type { PackageCode } from '@/lib/packages';
import { cn } from '@/lib/utils';

/**
 * Package artwork. One coherent visual language — a warm broadcast motif on a
 * tinted surface — with the illustration growing from a single signal to a
 * dense reach network as the package tier increases. Each tier has its own
 * motif, density and accent, so no two cards look the same, and adding a
 * larger package only needs one more scene entry.
 *
 * The SVG is decorative, never contains text, and is scaled with the card so
 * it stays sharp on mobile and desktop.
 */

type Motif = 'beacon' | 'bars' | 'ascent' | 'network' | 'orbit' | 'globe';

type Scene = {
  motif: Motif;
  /** Controls how much of the motif is drawn. Grows with the tier. */
  density: number;
  accent: string;
  /** Pale surface tint used by the package card. */
  tint: string;
};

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

const SCENES: Record<PackageCode, Scene> = {
  starter: { motif: 'beacon', density: 1, accent: '#F59E0B', tint: PACKAGE_TINTS.starter },
  basic: { motif: 'beacon', density: 2, accent: '#F97316', tint: PACKAGE_TINTS.basic },
  standard: { motif: 'bars', density: 3, accent: '#EA580C', tint: PACKAGE_TINTS.standard },
  growth: { motif: 'ascent', density: 4, accent: '#D97706', tint: PACKAGE_TINTS.growth },
  plus: { motif: 'bars', density: 5, accent: '#F97316', tint: PACKAGE_TINTS.plus },
  advanced: { motif: 'network', density: 6, accent: '#C2410C', tint: PACKAGE_TINTS.advanced },
  professional: { motif: 'orbit', density: 7, accent: '#B45309', tint: PACKAGE_TINTS.professional },
  business: { motif: 'network', density: 8, accent: '#9A3412', tint: PACKAGE_TINTS.business },
  premium: { motif: 'orbit', density: 9, accent: '#C2410C', tint: PACKAGE_TINTS.premium },
  enterprise: { motif: 'globe', density: 10, accent: '#7C2D12', tint: PACKAGE_TINTS.enterprise },
};

const NETWORK_NODES: Array<[number, number]> = [
  [58, 84], [92, 52], [134, 78], [170, 40], [198, 68],
  [86, 28], [150, 98], [212, 98], [120, 30], [44, 48],
  [178, 100], [70, 62],
];

function Beacon({ density, stroke, glow, accent }: { density: number; stroke: string; glow: string; accent: string }) {
  const rings = Math.min(5, density + 1);
  return (
    <g>
      <circle cx="180" cy="60" r="60" fill={glow} />
      {Array.from({ length: rings }).map((_, index) => (
        <circle
          key={index}
          cx="180"
          cy="60"
          r={15 + index * 14}
          fill="none"
          stroke={stroke}
          strokeWidth={index === 0 ? 1.6 : 1.1}
          strokeOpacity={0.7 - index * 0.11}
          strokeDasharray={index > 1 ? '2 6' : undefined}
          strokeLinecap="round"
        />
      ))}
      <circle cx="180" cy="60" r="6" fill={accent} fillOpacity="0.85" />
      <circle cx="180" cy="60" r="13" fill="none" stroke={accent} strokeOpacity="0.2" />
      <circle cx="120" cy="30" r="2.4" fill={accent} fillOpacity="0.4" />
      <circle cx="98" cy="78" r="1.8" fill={accent} fillOpacity="0.3" />
      <path d="M34 98c26 0 44-12 62-30" fill="none" stroke={stroke} strokeWidth="1.1" strokeLinecap="round" strokeOpacity="0.45" />
      <path d="M28 110c34 0 58-14 78-34" fill="none" stroke={stroke} strokeWidth="1" strokeLinecap="round" strokeOpacity="0.25" />
    </g>
  );
}

function Bars({ density, stroke, fill, accent }: { density: number; stroke: string; fill: string; accent: string }) {
  const count = Math.min(7, density + 2);
  const barWidth = 15;
  const gap = 10;
  const total = count * barWidth + (count - 1) * gap;
  const startX = 118 - total / 2;
  return (
    <g>
      <line x1="30" y1="104" x2="210" y2="104" stroke={stroke} strokeWidth="1" strokeOpacity="0.3" strokeDasharray="3 5" />
      {Array.from({ length: count }).map((_, index) => {
        const height = 20 + (index / Math.max(1, count - 1)) * 52 + (index % 2 === 0 ? 0 : 7);
        const x = startX + index * (barWidth + gap);
        return (
          <g key={index}>
            <rect
              x={x}
              y={104 - height}
              width={barWidth}
              height={height}
              rx="5"
              fill={index === count - 1 ? accent : fill}
              fillOpacity={index === count - 1 ? 0.55 : 0.9}
              stroke={stroke}
              strokeOpacity="0.45"
              strokeWidth="0.8"
            />
            <circle cx={x + barWidth / 2} cy={104 - height - 7} r="1.8" fill={accent} fillOpacity="0.45" />
          </g>
        );
      })}
      <path d="M30 84c22-2 38-10 54-24" fill="none" stroke={stroke} strokeWidth="1.1" strokeLinecap="round" strokeOpacity="0.35" strokeDasharray="4 6" />
    </g>
  );
}

function Ascent({ density, stroke, fill, accent }: { density: number; stroke: string; fill: string; accent: string }) {
  const count = Math.min(6, density + 1);
  const points = Array.from({ length: count }).map((_, index) => {
    const x = 38 + index * (164 / Math.max(1, count - 1));
    const y = 92 - (index / Math.max(1, count - 1)) * 54 - (index % 2 === 0 ? 0 : 5);
    return [x, y] as const;
  });
  const line = points.map(([x, y]) => `${x},${y}`).join(' ');
  const area = `M${points[0][0]} 104 L${points.map(([x, y]) => `${x} ${y}`).join(' L')} L${points[points.length - 1][0]} 104 Z`;
  return (
    <g>
      <path d={area} fill={fill} />
      <polyline points={line} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {points.map(([x, y], index) => (
        <g key={index}>
          <circle cx={x} cy={y} r={index === points.length - 1 ? 4.5 : 3} fill={accent} fillOpacity={index === points.length - 1 ? 0.85 : 0.4} />
          <line x1={x} y1={y + 8} x2={x} y2="104" stroke={stroke} strokeWidth="0.8" strokeOpacity="0.14" />
        </g>
      ))}
      <line x1="34" y1="104" x2="210" y2="104" stroke={stroke} strokeWidth="1" strokeOpacity="0.3" />
    </g>
  );
}

function Network({ density, stroke, fill, accent }: { density: number; stroke: string; fill: string; accent: string }) {
  const nodes = NETWORK_NODES.slice(0, Math.min(NETWORK_NODES.length, density + 2));
  return (
    <g>
      <circle cx="120" cy="60" r="52" fill={fill} />
      {nodes.map(([x, y], index) => (
        <line key={`line-${index}`} x1="120" y1="60" x2={x} y2={y} stroke={stroke} strokeWidth="0.9" strokeOpacity="0.3" />
      ))}
      {nodes.map(([x, y], index) => (
        <circle key={`node-${index}`} cx={x} cy={y} r={index % 3 === 0 ? 3.2 : 2.2} fill={accent} fillOpacity={index % 3 === 0 ? 0.7 : 0.4} />
      ))}
      <circle cx="120" cy="60" r="8" fill={fill} stroke={stroke} strokeOpacity="0.5" />
      <circle cx="120" cy="60" r="3.6" fill={accent} fillOpacity="0.85" />
    </g>
  );
}

function Orbit({ density, stroke, fill, accent }: { density: number; stroke: string; fill: string; accent: string }) {
  const rings = Math.min(4, 1 + Math.floor(density / 3));
  return (
    <g>
      <circle cx="120" cy="60" r="54" fill={fill} />
      <g transform="rotate(-16 120 60)">
        {Array.from({ length: rings }).map((_, index) => (
          <ellipse
            key={index}
            cx="120"
            cy="60"
            rx={72 - index * 13}
            ry={26 - index * 3}
            fill="none"
            stroke={stroke}
            strokeWidth={index === 0 ? 1.5 : 1}
            strokeOpacity={0.5 - index * 0.08}
          />
        ))}
        {Array.from({ length: Math.min(5, Math.ceil(density / 2)) }).map((_, index) => {
          const angle = (index / Math.min(5, Math.ceil(density / 2))) * Math.PI * 2 - 0.6;
          const x = 120 + Math.cos(angle) * 72;
          const y = 60 + Math.sin(angle) * 26;
          return <circle key={index} cx={x} cy={y} r={index % 2 === 0 ? 3 : 2.2} fill={accent} fillOpacity="0.55" />;
        })}
      </g>
      <ellipse cx="120" cy="60" rx="52" ry="16" fill="none" stroke={stroke} strokeWidth="0.9" strokeOpacity="0.16" transform="rotate(32 120 60)" />
      <circle cx="120" cy="60" r="7" fill={fill} />
      <circle cx="120" cy="60" r="3" fill={accent} fillOpacity="0.85" />
    </g>
  );
}

function Globe({ density, stroke, fill, accent, prefix }: { density: number; stroke: string; fill: string; accent: string; prefix: string }) {
  return (
    <g>
      <circle cx="120" cy="60" r="44" fill={fill} />
      <clipPath id={`${prefix}-globe`}>
        <circle cx="120" cy="60" r="44" />
      </clipPath>
      <g clipPath={`url(#${prefix}-globe)`}>
        <circle cx="120" cy="60" r="44" fill="none" stroke={stroke} strokeWidth="1.4" strokeOpacity="0.55" />
        <ellipse cx="120" cy="60" rx="15" ry="44" fill="none" stroke={stroke} strokeWidth="0.9" strokeOpacity="0.38" />
        <ellipse cx="120" cy="60" rx="30" ry="44" fill="none" stroke={stroke} strokeWidth="0.9" strokeOpacity="0.3" />
        <line x1="76" y1="44" x2="164" y2="44" stroke={stroke} strokeWidth="0.8" strokeOpacity="0.3" />
        <line x1="76" y1="60" x2="164" y2="60" stroke={stroke} strokeWidth="0.8" strokeOpacity="0.22" />
        <line x1="76" y1="76" x2="164" y2="76" stroke={stroke} strokeWidth="0.8" strokeOpacity="0.3" />
      </g>
      {Array.from({ length: Math.min(8, density) }).map((_, index) => {
        const angle = (index / Math.min(8, density)) * Math.PI * 2;
        const x = 120 + Math.cos(angle) * 44;
        const y = 60 + Math.sin(angle) * 44;
        return <circle key={index} cx={x} cy={y} r={index % 2 === 0 ? 2.8 : 1.9} fill={accent} fillOpacity="0.55" />;
      })}
      <circle cx="120" cy="60" r="3.4" fill={accent} fillOpacity="0.85" />
    </g>
  );
}

export function PackageArt({ code, className }: { code: PackageCode; className?: string }) {
  const scene = SCENES[code] ?? SCENES.starter;
  const prefix = `qa-${code}`;
  const stroke = `url(#${prefix}-stroke)`;
  const fill = `url(#${prefix}-fill)`;
  const glow = `url(#${prefix}-glow)`;

  return (
    <svg
      viewBox="0 0 240 120"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className={cn('pointer-events-none absolute inset-0 h-full w-full', className)}
    >
      <defs>
        <linearGradient id={`${prefix}-stroke`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor={scene.accent} stopOpacity="0.25" />
          <stop offset="55%" stopColor={scene.accent} stopOpacity="0.6" />
          <stop offset="100%" stopColor={scene.accent} stopOpacity="0.85" />
        </linearGradient>
        <linearGradient id={`${prefix}-fill`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor={scene.accent} stopOpacity="0.04" />
          <stop offset="55%" stopColor={scene.accent} stopOpacity="0.16" />
          <stop offset="100%" stopColor={scene.accent} stopOpacity="0.32" />
        </linearGradient>
        <radialGradient id={`${prefix}-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={scene.accent} stopOpacity="0.18" />
          <stop offset="100%" stopColor={scene.accent} stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="240" height="120" fill={glow} />
      <circle cx="24" cy="18" r="1.5" fill={scene.accent} fillOpacity="0.18" />
      <circle cx="220" cy="24" r="1.8" fill={scene.accent} fillOpacity="0.2" />
      <circle cx="38" cy="96" r="1.2" fill={scene.accent} fillOpacity="0.16" />

      {scene.motif === 'beacon' && <Beacon density={scene.density} stroke={stroke} glow={glow} accent={scene.accent} />}
      {scene.motif === 'bars' && <Bars density={scene.density} stroke={stroke} fill={fill} accent={scene.accent} />}
      {scene.motif === 'ascent' && <Ascent density={scene.density} stroke={stroke} fill={fill} accent={scene.accent} />}
      {scene.motif === 'network' && <Network density={scene.density} stroke={stroke} fill={fill} accent={scene.accent} />}
      {scene.motif === 'orbit' && <Orbit density={scene.density} stroke={stroke} fill={fill} accent={scene.accent} />}
      {scene.motif === 'globe' && <Globe density={scene.density} stroke={stroke} fill={fill} accent={scene.accent} prefix={prefix} />}
    </svg>
  );
}
