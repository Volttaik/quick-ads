'use client';

import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, ImagePlus, Play, UploadCloud, Video, X } from 'lucide-react';
import {
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  MAX_IMAGES_PER_AD,
  MAX_MEDIA_PER_AD,
  MAX_VIDEO_BYTES,
  MAX_VIDEOS_PER_AD,
  VIDEO_TYPES,
} from '@/lib/constants';

export type MediaDraft = {
  localId: string;
  key?: string;
  url: string;
  type: 'image' | 'video';
  mimeType: string;
  size: number;
  progress: number;
  status: 'uploading' | 'ready' | 'error';
  error?: string;
  persisted?: boolean;
  file?: File;
};

export function fileSize(bytes: number) {
  if (!bytes) return '';
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`;
}

async function uploadOne(
  draft: MediaDraft,
  onProgress: (progress: number) => void,
  onReady: (key: string) => void,
  onError: (message: string) => void,
  abortRefs: React.MutableRefObject<Map<string, XMLHttpRequest>>,
) {
  const file = draft.file;
  if (!file) return;
  try {
    const presign = await fetch('/api/uploads/presign', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        filename: file.name,
        contentType: file.type,
        size: file.size,
        namespace: 'ads',
      }),
    });
    const upload = (await presign.json()) as { uploadUrl?: string; key?: string; error?: string };
    if (!presign.ok || !upload.uploadUrl || !upload.key) {
      throw new Error(upload.error || 'Could not prepare this upload.');
    }
    await new Promise<void>((resolve, reject) => {
      const request = new XMLHttpRequest();
      abortRefs.current.set(draft.localId, request);
      request.open('PUT', upload.uploadUrl as string);
      request.setRequestHeader('content-type', file.type);
      request.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(Math.max(1, Math.min(99, Math.round((event.loaded / event.total) * 100))));
        }
      };
      request.onload = () => {
        abortRefs.current.delete(draft.localId);
        if (request.status >= 200 && request.status < 300) resolve();
        else reject(new Error('Upload failed. The storage bucket may need a CORS rule for this site.'));
      };
      request.onerror = () => {
        abortRefs.current.delete(draft.localId);
        reject(new Error('The file could not be uploaded. Check your connection and the R2 CORS rule.'));
      };
      request.onabort = () => {
        abortRefs.current.delete(draft.localId);
        reject(new Error('Upload cancelled.'));
      };
      request.send(file);
    });
    onProgress(100);
    onReady(upload.key);
  } catch (error) {
    onError(error instanceof Error ? error.message : 'Upload failed.');
  }
}

export function MediaEditor({
  value,
  onChange,
  disabled = false,
}: {
  value: MediaDraft[];
  onChange: (next: MediaDraft[]) => void;
  disabled?: boolean;
}) {
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRefs = useRef<Map<string, XMLHttpRequest>>(new Map());

  const update = (localId: string, patch: Partial<MediaDraft>) => {
    onChange(value.map((item) => (item.localId === localId ? { ...item, ...patch } : item)));
  };

  const addFiles = (files: FileList | File[]) => {
    if (disabled) return;
    setNotice('');
    const incoming = Array.from(files);
    if (!incoming.length) return;
    const counts = {
      image: value.filter((item) => item.type === 'image').length,
      video: value.filter((item) => item.type === 'video').length,
    };
    const accepted: MediaDraft[] = [];
    for (const file of incoming) {
      const isImage = (IMAGE_TYPES as readonly string[]).includes(file.type);
      const isVideo = (VIDEO_TYPES as readonly string[]).includes(file.type);
      if (!isImage && !isVideo) {
        setNotice(`${file.name} is not a supported image or video.`);
        continue;
      }
      if (isImage && file.size > MAX_IMAGE_BYTES) {
        setNotice(`${file.name} is larger than 10 MB.`);
        continue;
      }
      if (isVideo && file.size > MAX_VIDEO_BYTES) {
        setNotice(`${file.name} is larger than the 50 MB per-video limit.`);
        continue;
      }
      if (counts.image + counts.video >= MAX_MEDIA_PER_AD) {
        setNotice(`An advertisement can contain up to ${MAX_MEDIA_PER_AD} media files.`);
        break;
      }
      if (isImage && counts.image >= MAX_IMAGES_PER_AD) {
        setNotice(`Add up to ${MAX_IMAGES_PER_AD} images.`);
        continue;
      }
      if (isVideo && counts.video >= MAX_VIDEOS_PER_AD) {
        setNotice(`Add up to ${MAX_VIDEOS_PER_AD} videos.`);
        continue;
      }
      counts[isImage ? 'image' : 'video'] += 1;
      accepted.push({
        localId: crypto.randomUUID(),
        url: URL.createObjectURL(file),
        type: isImage ? 'image' : 'video',
        mimeType: file.type,
        size: file.size,
        progress: 0,
        status: 'uploading',
        file,
      });
    }
    if (!accepted.length) return;
    onChange([...value, ...accepted]);
    for (const draft of accepted) {
      void uploadOne(
        draft,
        (progress) => update(draft.localId, { progress }),
        (key) => update(draft.localId, { key, status: 'ready', progress: 100, file: undefined }),
        (error) => update(draft.localId, { status: 'error', error }),
        abortRefs,
      );
    }
  };

  const remove = (item: MediaDraft) => {
    abortRefs.current.get(item.localId)?.abort();
    if (!item.persisted && item.key) {
      void fetch('/api/uploads', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: item.key }),
      }).catch(() => undefined);
    }
    if (item.url.startsWith('blob:')) URL.revokeObjectURL(item.url);
    onChange(value.filter((entry) => entry.localId !== item.localId));
  };

  const move = (index: number, direction: number) => {
    const target = index + direction;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const dropAt = (index: number) => {
    if (dragIndex === null || dragIndex === index) return;
    const next = [...value];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(index, 0, moved);
    onChange(next);
    setDragIndex(null);
  };

  const ready = value.filter((item) => item.status === 'ready').length;

  return (
    <div className="flex flex-col gap-4">
      <div
        role="button"
        tabIndex={0}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(event) => {
          if ((event.key === 'Enter' || event.key === ' ') && !disabled) inputRef.current?.click();
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          addFiles(event.dataTransfer.files);
        }}
        className={`flex min-h-[142px] cursor-pointer flex-col items-center justify-center gap-2 rounded-large border border-dashed px-5 py-6 text-center transition-colors ${
          dragging
            ? 'border-primary bg-orange-50'
            : 'border-default-300 bg-default-50 hover:border-primary/60 hover:bg-orange-50/40'
        } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
      >
        <span className="flex items-center gap-2">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-primary shadow-sm">
            <ImagePlus className="h-5 w-5" />
          </span>
          <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-primary shadow-sm">
            <Video className="h-5 w-5" />
          </span>
        </span>
        <p className="text-sm font-medium">Add photos and videos</p>
        <p className="max-w-sm text-xs leading-relaxed text-default-500">
          Select several files at once or drop them here. Images up to 10 MB; each video up to 50 MB.
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
          className="hidden"
          disabled={disabled}
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = '';
          }}
        />
      </div>

      {notice && (
        <p role="alert" className="rounded-medium border border-danger-200 bg-danger-50 px-3 py-2 text-xs text-danger-700">
          {notice}
        </p>
      )}

      {value.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-default-500">
              {value.length} file{value.length === 1 ? '' : 's'} · drag to reorder
            </p>
            <p className="text-[11px] text-default-400">
              {ready}/{value.length} uploaded
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {value.map((item, index) => (
              <div
                key={item.localId}
                draggable={!disabled}
                onDragStart={() => setDragIndex(index)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => dropAt(index)}
                className="group relative overflow-hidden rounded-large border border-default-200 bg-background shadow-sm"
              >
                <div className="relative aspect-square bg-default-100">
                  {item.type === 'image' ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.url} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <video src={item.url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                  )}
                  {item.type === 'video' && (
                    <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/15 text-white">
                      <span className="grid h-9 w-9 place-items-center rounded-full bg-black/55">
                        <Play className="h-4 w-4 fill-current" />
                      </span>
                    </span>
                  )}
                  <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white">
                    {index + 1} {item.type === 'image' ? 'Photo' : 'Video'}
                  </span>
                  <button
                    type="button"
                    onClick={() => remove(item)}
                    disabled={disabled}
                    aria-label={`Remove ${item.type} ${index + 1}`}
                    className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white hover:bg-danger disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>

                  {item.status === 'uploading' && (
                    <div className="absolute inset-x-0 bottom-0 bg-black/65 px-2 py-2">
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/25">
                        <div
                          className="h-full rounded-full bg-white transition-[width] duration-200"
                          style={{ width: `${Math.max(3, item.progress)}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[10px] text-white">Uploading {item.progress}%</p>
                    </div>
                  )}
                  {item.status === 'error' && (
                    <div className="absolute inset-0 flex items-end bg-danger-900/70 p-2">
                      <p className="line-clamp-3 text-[10px] leading-snug text-white">{item.error}</p>
                    </div>
                  )}
                  {item.status === 'ready' && (
                    <span className="absolute bottom-1.5 left-1.5 rounded-full bg-success-600 px-2 py-0.5 text-[10px] font-medium text-white">
                      Uploaded
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 border-t border-default-100 px-1.5 py-1.5">
                  <div className="flex min-w-0 items-center gap-1 text-[10px] text-default-400">
                    <GripVertical className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{fileSize(item.size)}</span>
                  </div>
                  <div className="flex shrink-0 gap-0.5">
                    <button
                      type="button"
                      onClick={() => move(index, -1)}
                      disabled={disabled || index === 0}
                      aria-label={`Move media ${index + 1} earlier`}
                      className="grid h-6 w-6 place-items-center rounded text-default-500 hover:bg-default-100 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(index, 1)}
                      disabled={disabled || index === value.length - 1}
                      aria-label={`Move media ${index + 1} later`}
                      className="grid h-6 w-6 place-items-center rounded text-default-500 hover:bg-default-100 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {value.length === 0 && (
        <p className="flex items-center gap-1.5 text-[11px] text-default-400">
          <UploadCloud className="h-3.5 w-3.5" /> Media is optional. Your public page can use text and contact buttons alone.
        </p>
      )}
    </div>
  );
}
