'use client';

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Play, X } from 'lucide-react';
import type { AdMedia } from '@/lib/types';

export function PublicMediaGallery({ media, title }: { media: AdMedia[]; title: string }) {
  const [active, setActive] = useState(0);
  const [fullSize, setFullSize] = useState(false);

  useEffect(() => {
    if (media.length < 2) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') setActive((value) => (value - 1 + media.length) % media.length);
      if (event.key === 'ArrowRight') setActive((value) => (value + 1) % media.length);
      if (event.key === 'Escape') setFullSize(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [media.length]);

  useEffect(() => {
    if (active >= media.length) setActive(0);
  }, [active, media.length]);

  if (!media.length) {
    return (
      <div className="flex h-48 items-center justify-center bg-gradient-to-br from-orange-100 via-orange-50 to-background text-sm font-medium text-primary sm:h-64">
        Quick Ads
      </div>
    );
  }

  const item = media[Math.min(active, media.length - 1)];
  const change = (direction: number) =>
    setActive((value) => (value + direction + media.length) % media.length);

  return (
    <div className="bg-default-950">
      <div className="relative flex min-h-[260px] items-center justify-center overflow-hidden bg-black sm:min-h-[360px]">
        {item.type === 'video' ? (
          <video
            key={item.id}
            src={item.url}
            controls
            playsInline
            preload="metadata"
            className="max-h-[70vh] w-full bg-black object-contain"
          >
            <track kind="captions" />
          </video>
        ) : (
          <button
            type="button"
            onClick={() => setFullSize(true)}
            className="group relative flex w-full cursor-zoom-in items-center justify-center"
            aria-label="View full-size image"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.url}
              alt={item.altText || `${title} — image ${active + 1}`}
              className="max-h-[70vh] w-full object-contain"
              loading="eager"
            />
            <span className="absolute bottom-3 right-3 grid h-9 w-9 place-items-center rounded-full bg-black/60 text-white opacity-80 transition-opacity group-hover:opacity-100">
              <Maximize2 className="h-4 w-4" />
            </span>
          </button>
        )}

        {media.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => change(-1)}
              aria-label="Previous media"
              className="absolute left-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-opacity hover:bg-black/75"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => change(1)}
              aria-label="Next media"
              className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-opacity hover:bg-black/75"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
            <span className="absolute bottom-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">
              {active + 1} / {media.length}
            </span>
          </>
        )}
      </div>

      {media.length > 1 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-3 py-3">
          {media.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setActive(index)}
              aria-label={`Show ${entry.type} ${index + 1}`}
              aria-current={index === active}
              className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-medium border-2 transition-opacity ${
                index === active ? 'border-primary opacity-100' : 'border-transparent opacity-65 hover:opacity-100'
              }`}
            >
              {entry.type === 'image' ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={entry.url} alt="" className="h-full w-full object-cover" loading="lazy" />
              ) : (
                <span className="grid h-full w-full place-items-center bg-default-800 text-white">
                  <Play className="h-4 w-4 fill-current" />
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {fullSize && item.type === 'image' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full-size advertisement image"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-3"
          onClick={() => setFullSize(false)}
        >
          <button
            type="button"
            aria-label="Close full-size image"
            className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={item.url} alt={item.altText || title} className="max-h-full max-w-full object-contain" />
        </div>
      )}
    </div>
  );
}
