'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type GalleryMedia = {
  id: string;
  kind: 'image' | 'video';
  url: string;
  mimeType: string;
};

/**
 * Public media gallery for an advertisement: one large viewer plus a thumbnail
 * strip, and a full-screen viewer for a closer look. Videos load metadata only
 * until they are played, so a page with several videos stays fast on mobile.
 */
export function PublicMediaGallery({ media, title }: { media: GalleryMedia[]; title: string }) {
  const [active, setActive] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);

  const count = media.length;
  const current = media[Math.min(active, Math.max(0, count - 1))];

  const go = useCallback(
    (direction: -1 | 1) => {
      if (count < 2) return;
      setActive((index) => (index + direction + count) % count);
    },
    [count],
  );

  useEffect(() => {
    if (!viewerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setViewerOpen(false);
      if (event.key === 'ArrowRight') go(1);
      if (event.key === 'ArrowLeft') go(-1);
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [viewerOpen, go]);

  // Keep the selected thumbnail visible in the strip on small screens.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const thumb = strip.querySelector<HTMLElement>(`[data-media-index="${active}"]`);
    if (!thumb) return;
    const left = thumb.offsetLeft - 8;
    const right = left + thumb.offsetWidth + 16;
    if (left < strip.scrollLeft) strip.scrollTo({ left, behavior: 'smooth' });
    else if (right > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: right - strip.clientWidth, behavior: 'smooth' });
    }
  }, [active]);

  if (!current) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center rounded-[20px] bg-gradient-to-br from-orange-100 to-amber-50 text-sm font-medium text-primary">
        Quick Ads
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-[20px] bg-black/5 ring-1 ring-black/5">
        {current.kind === 'video' ? (
          <video
            key={current.id}
            src={current.url}
            controls
            playsInline
            preload="metadata"
            className="max-h-[520px] w-full bg-black object-contain"
          />
        ) : (
          <button
            type="button"
            onClick={() => setViewerOpen(true)}
            aria-label={`View ${title} image ${active + 1} of ${count} full size`}
            className="block w-full cursor-zoom-in"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={current.url}
              alt={`${title} — image ${active + 1} of ${count}`}
              className="max-h-[520px] w-full object-contain"
              loading={active === 0 ? 'eager' : 'lazy'}
              fetchPriority={active === 0 ? 'high' : 'auto'}
              decoding="async"
            />
          </button>
        )}

        {count > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous media"
              onClick={() => go(-1)}
              className="absolute left-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-foreground shadow-sm backdrop-blur transition hover:bg-white"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label="Next media"
              onClick={() => go(1)}
              className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-foreground shadow-sm backdrop-blur transition hover:bg-white"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
            <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">
              {active + 1} / {count}
            </span>
          </>
        )}
      </div>

      {count > 1 && (
        <div
          ref={stripRef}
          role="group"
          aria-label="Advertisement media"
          className="no-scrollbar flex gap-2 overflow-x-auto pb-1"
        >
          {media.map((item, index) => (
            <button
              key={item.id}
              type="button"
              data-media-index={index}
              onClick={() => setActive(index)}
              aria-label={`Show media ${index + 1}`}
              aria-pressed={index === active}
              className={cn(
                'relative h-16 w-20 shrink-0 overflow-hidden rounded-xl ring-1 transition',
                index === active ? 'ring-2 ring-primary' : 'opacity-80 ring-black/10 hover:opacity-100',
              )}
            >
              {item.kind === 'video' ? (
                <>
                  <video
                    src={item.url}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full bg-black object-cover"
                  />
                  <span className="absolute inset-0 grid place-items-center bg-black/25 text-white">
                    <Play className="h-4 w-4 fill-current" />
                  </span>
                </>
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={item.url}
                  alt=""
                  className="h-full w-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
              )}
            </button>
          ))}
        </div>
      )}

      {viewerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${title} media viewer`}
          className="fixed inset-0 z-50 flex flex-col bg-black/95 p-3 text-white"
          onClick={(event) => {
            if (event.target === event.currentTarget) setViewerOpen(false);
          }}
        >
          <div className="flex items-center justify-between px-1 py-1">
            <span className="text-xs font-medium text-white/70">
              {active + 1} / {count}
            </span>
            <button
              type="button"
              onClick={() => setViewerOpen(false)}
              aria-label="Close viewer"
              className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="relative flex flex-1 items-center justify-center">
            {current.kind === 'video' ? (
              <video
                key={current.id}
                src={current.url}
                controls
                autoPlay
                playsInline
                className="max-h-full max-w-full"
              />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={current.url}
                alt={`${title} — image ${active + 1} of ${count}`}
                className="max-h-full max-w-full object-contain"
              />
            )}

            {count > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous media"
                  onClick={() => go(-1)}
                  className="absolute left-0 grid h-11 w-11 place-items-center rounded-full bg-white/10 transition hover:bg-white/20"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  aria-label="Next media"
                  onClick={() => go(1)}
                  className="absolute right-0 grid h-11 w-11 place-items-center rounded-full bg-white/10 transition hover:bg-white/20"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
