'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { PACKAGES, formatMessages, formatNaira, type PackageCode } from '@/lib/packages';
import { PackageArt, PACKAGE_TINTS } from '@/components/PackageArt';
import { cn } from '@/lib/utils';

type PackageSelectorProps = {
  value: PackageCode | '';
  onChange: (code: PackageCode) => void;
  disabled?: boolean;
  label?: string;
  hint?: string;
};

/**
 * Horizontally scrollable package picker. Native overflow scrolling keeps
 * touch scrolling intact; the arrow buttons and edge fades are desktop-only
 * affordances, and never cover the card content.
 */
export function PackageSelector({
  value,
  onChange,
  disabled = false,
  label = 'Choose your package',
  hint = '₦2,000 per 100 messages',
}: PackageSelectorProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const reduceMotion = useReducedMotion();

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    setEdges({
      left: track.scrollLeft > 4,
      right: track.scrollLeft + track.clientWidth < track.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  // Keep the active card visible when a package is restored (for example when
  // editing an unpaid campaign) without moving the whole page.
  useEffect(() => {
    const track = trackRef.current;
    if (!track || !value) return;
    const card = track.querySelector<HTMLElement>(`[data-package="${value}"]`);
    if (!card) return;
    const left = card.offsetLeft - 10;
    const right = left + card.offsetWidth + 20;
    if (left < track.scrollLeft) {
      track.scrollTo({ left, behavior: reduceMotion ? 'auto' : 'smooth' });
    } else if (right > track.scrollLeft + track.clientWidth) {
      track.scrollTo({ left: right - track.clientWidth, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }, [value, reduceMotion]);

  const scrollBy = (direction: -1 | 1) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollBy({ left: direction * Math.max(220, track.clientWidth * 0.7), behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  return (
    <section aria-labelledby="package-selector-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="package-selector-title" className="text-[15px] font-semibold tracking-tight">
            {label}
          </h2>
          <p className="mt-0.5 text-xs text-default-500">
            {disabled ? 'This campaign keeps the package it was purchased with.' : 'One payment per campaign. No subscription, no recurring billing.'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-full border border-default-200 bg-background px-2.5 py-1 text-[11px] font-medium text-default-500">
            {hint}
          </span>
          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              aria-label="Scroll packages left"
              disabled={!edges.left}
              onClick={() => scrollBy(-1)}
              className="grid h-8 w-8 place-items-center rounded-full border border-default-200 bg-background text-default-600 transition-colors hover:border-primary hover:text-primary disabled:pointer-events-none disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Scroll packages right"
              disabled={!edges.right}
              onClick={() => scrollBy(1)}
              className="grid h-8 w-8 place-items-center rounded-full border border-default-200 bg-background text-default-600 transition-colors hover:border-primary hover:text-primary disabled:pointer-events-none disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="relative">
        {edges.left && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 z-10 hidden w-8 bg-gradient-to-r from-background to-transparent sm:block" />
        )}
        {edges.right && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 z-10 hidden w-8 bg-gradient-to-l from-background to-transparent sm:block" />
        )}
        <div
          ref={trackRef}
          onScroll={measure}
          role="group"
          aria-label="Advertising packages"
          className="no-scrollbar -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 pt-1 [touch-action:pan-x_pan-y]"
        >
          {PACKAGES.map((item) => {
            const active = value === item.code;
            const style = {
              '--tier-tint': PACKAGE_TINTS[item.code],
              '--tier-accent': '#F2661B',
            } as CSSProperties;
            return (
              <motion.button
                key={item.code}
                type="button"
                data-package={item.code}
                aria-pressed={active}
                disabled={disabled}
                onClick={() => onChange(item.code)}
                style={style}
                whileHover={disabled || reduceMotion ? undefined : { y: -3 }}
                whileTap={disabled || reduceMotion ? undefined : { scale: 0.985 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className={cn(
                  'package-surface group relative w-[164px] shrink-0 snap-start overflow-hidden rounded-large border text-left transition-[border-color,box-shadow] duration-200 dark:shadow-sm sm:w-[178px]',
                  active
                    ? 'border-primary shadow-md ring-2 ring-primary/20'
                    : 'border-default-200 hover:border-primary/45 hover:shadow-sm',
                  disabled ? 'cursor-not-allowed opacity-75' : 'cursor-pointer',
                )}
              >
                <span className="relative block h-[72px] overflow-hidden">
                  <PackageArt code={item.code} />
                  <span
                    className={cn(
                      'absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full border transition-colors',
                      active
                        ? 'border-primary bg-primary text-white'
                        : 'border-white/80 bg-white/75 text-transparent group-hover:border-primary/50',
                    )}
                  >
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <span className="absolute left-2.5 top-2 rounded-full bg-white/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-default-600">
                    Tier {item.tier}
                  </span>
                </span>
                <span className="block px-3 pb-3 pt-2.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-default-500">
                    {item.name}
                  </span>
                  <span className="mt-0.5 block text-[19px] font-semibold leading-tight tracking-tight">
                    {formatNaira(item.price)}
                  </span>
                  <span className="mt-0.5 block text-xs text-default-500">
                    {formatMessages(item.messages)} messages
                  </span>
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>
      <p className="text-[11px] text-default-400 sm:hidden">Swipe to see every package.</p>
    </section>
  );
}
