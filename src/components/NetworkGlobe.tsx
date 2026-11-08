import { cn } from '@/lib/utils';

/**
 * The Quick Ads network globe.
 *
 * A CSS/SVG sphere rather than a 3D engine: it stays crisp at any size, costs
 * nothing to load and never competes with the page's content. Meridians and
 * latitude rings rotate slowly inside a fixed sphere, so it reads as a globe
 * while the surrounding cards stay perfectly still.
 */

const MERIDIANS = [0, 30, 60, 90, 120, 150];
const LATITUDES = [-0.62, -0.32, 0, 0.32, 0.62];

/** Deterministic pin positions: no randomness between server and client. */
const PINS = [
  { x: 0.3, y: 0.34 },
  { x: 0.52, y: 0.24 },
  { x: 0.7, y: 0.4 },
  { x: 0.42, y: 0.52 },
  { x: 0.62, y: 0.63 },
  { x: 0.28, y: 0.62 },
  { x: 0.48, y: 0.76 },
];

export default function NetworkGlobe({ className }: { className?: string }) {
  return (
    <div className={cn('relative aspect-square w-full max-w-[220px]', className)} aria-hidden>
      <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_32%_28%,rgba(249,115,22,0.28),rgba(249,115,22,0.05)_58%,transparent_72%)] blur-md" />
      <svg viewBox="0 0 200 200" className="relative h-full w-full">
        <defs>
          <radialGradient id="qa-globe-fill" cx="34%" cy="28%" r="78%">
            <stop offset="0%" stopColor="#fed7aa" stopOpacity="0.95" />
            <stop offset="55%" stopColor="#fb923c" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#9a3412" stopOpacity="0.75" />
          </radialGradient>
          <clipPath id="qa-globe-clip">
            <circle cx="100" cy="100" r="74" />
          </clipPath>
        </defs>

        <circle cx="100" cy="100" r="78" fill="#f97316" opacity="0.08" />
        <circle cx="100" cy="100" r="74" fill="url(#qa-globe-fill)" stroke="#ea580c" strokeOpacity="0.55" />
        <circle cx="100" cy="100" r="74" fill="#0f172a" opacity="0.06" />

        <g clipPath="url(#qa-globe-clip)" stroke="#ffffff" strokeOpacity="0.5" fill="none">
          {/* Longitude lines, gently rotated for a sphere feel. */}
          {MERIDIANS.map((angle) => (
            <ellipse
              key={`m-${angle}`}
              cx="100"
              cy="100"
              rx={74 * Math.abs(Math.cos((angle * Math.PI) / 180)) + 1}
              ry="74"
              transform={`rotate(${angle === 0 ? 0 : 0} 100 100)`}
              strokeWidth="0.9"
            />
          ))}
          {/* Latitude rings: flatter towards the poles. */}
          {LATITUDES.map((offset) => (
            <ellipse
              key={`l-${offset}`}
              cx="100"
              cy={100 + offset * 74}
              rx={Math.sqrt(Math.max(0, 1 - offset * offset)) * 74}
              ry={Math.max(2, Math.sqrt(Math.max(0, 1 - offset * offset)) * 12)}
              strokeWidth="0.8"
            />
          ))}
        </g>

        {/* Reach pins, with two pulsing so the globe feels alive. */}
        {PINS.map((pin, index) => (
          <g key={`p-${index}`}>
            <circle
              cx={pin.x * 200}
              cy={pin.y * 200}
              r="3.1"
              fill="#fff7ed"
              stroke="#ea580c"
              strokeWidth="1"
            />
            {index % 3 === 0 && (
              <circle
                cx={pin.x * 200}
                cy={pin.y * 200}
                r="7"
                fill="none"
                stroke="#ffffff"
                strokeOpacity="0.55"
                strokeWidth="0.9"
                className="animate-[ping_3.4s_ease-out_infinite]"
                style={{ animationDelay: `${index * 0.7}s`, transformOrigin: `${pin.x * 200}px ${pin.y * 200}px` }}
              />
            )}
          </g>
        ))}

        <circle cx="100" cy="100" r="74" fill="none" stroke="#ea580c" strokeOpacity="0.3" strokeWidth="1" />
      </svg>

      {/* Orbit ring for depth. */}
      <div className="absolute inset-x-2 top-1/2 h-[42%] -translate-y-1/2 rounded-[50%] border border-orange-300/40 dark:border-orange-500/25" />
    </div>
  );
}
