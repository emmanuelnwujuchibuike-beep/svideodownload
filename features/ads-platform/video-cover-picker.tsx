"use client";

import { Check, ImagePlus, LoaderCircle } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { AiButton } from "@/features/ai/design/ai-button";
import { IMAGE_MIME_TYPES } from "@/lib/ads-platform/creative-validation";

import { coverFromImage, coverFromVideoFrame } from "./upload-client";

/**
 * Choose the video ad's cover (owner, 2026-12-03: "the video should show the video cover and user should be able to select
 * video cover"). Slide through the video to the frame you want, or pick a picture of your own. The cover is what every
 * slot shows before the video plays — the Apps Studio card, the History grid, the reward moments.
 *
 * Everything happens on the advertiser's own copy of the file (an object URL): nothing is uploaded until "Use this cover".
 */
export function VideoCoverPicker({ file, onDone, onCancel }: { file: File; onDone: (cover: Blob | null) => void; onCancel: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const inputId = useId();
  const [src] = useState(() => URL.createObjectURL(file));
  const [duration, setDuration] = useState(0);
  const [at, setAt] = useState(0);
  const [own, setOwn] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => URL.revokeObjectURL(src), [src]);
  useEffect(() => () => {
    if (own) URL.revokeObjectURL(own.url);
  }, [own]);

  const seek = (t: number) => {
    setAt(t);
    const v = videoRef.current;
    if (v) v.currentTime = t;
  };

  const confirm = async () => {
    setBusy(true);
    const cover = own ? own.blob : videoRef.current ? await coverFromVideoFrame(videoRef.current) : null;
    setBusy(false);
    onDone(cover);
  };

  return (
    <div className="mt-4 rounded-[1.6rem] bg-white p-4 ring-1 ring-inset ring-black/[0.07] dark:bg-white/[0.04] dark:ring-white/10">
      <p className="text-[15px] font-semibold">Choose your video cover</p>
      <p className="mt-0.5 text-[12.5px] text-muted-foreground">People see this picture before your video plays. Slide to the moment you want, or use your own picture.</p>

      <div className="relative mt-3 overflow-hidden rounded-2xl bg-black">
        {own ? (
          // eslint-disable-next-line @next/next/no-img-element -- the advertiser's own local picture
          <img src={own.url} alt="Your cover" className="mx-auto block max-h-[50vh] w-full object-contain" />
        ) : (
          <video
            ref={videoRef}
            src={src}
            muted
            playsInline
            preload="auto"
            onLoadedMetadata={(e) => {
              const d = Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0;
              setDuration(d);
              const first = Math.min(0.5, d / 2);
              e.currentTarget.currentTime = first;
              setAt(first);
            }}
            className="mx-auto block max-h-[50vh] w-full object-contain"
          />
        )}
      </div>

      {own ? null : (
        <label className="mt-3 block">
          <span className="sr-only">Cover moment</span>
          <input
            type="range"
            min={0}
            max={Math.max(0.1, duration)}
            step={0.05}
            value={at}
            disabled={!duration}
            onChange={(e) => seek(Number(e.target.value))}
            className="w-full accent-indigo-600"
          />
          <span className="mt-1 block text-center text-[12px] tabular-nums text-muted-foreground">
            {at.toFixed(1)} s of {duration.toFixed(1)} s
          </span>
        </label>
      )}

      <input
        id={inputId}
        type="file"
        accept={IMAGE_MIME_TYPES.join(",")}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true);
          void coverFromImage(f).then((blob) => {
            setBusy(false);
            if (blob) setOwn({ blob, url: URL.createObjectURL(blob) });
          });
        }}
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <AiButton onClick={() => void confirm()} disabled={busy} icon={busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}>
          Use this cover
        </AiButton>
        {own ? (
          <AiButton variant="secondary" onClick={() => setOwn(null)} disabled={busy}>
            Pick from the video
          </AiButton>
        ) : (
          <label htmlFor={inputId} className="inline-flex min-h-[2.75rem] cursor-pointer items-center gap-1.5 rounded-full px-3 text-[13.5px] font-semibold text-indigo-700 dark:text-indigo-300">
            <ImagePlus className="h-4 w-4" aria-hidden /> Use my own picture
          </label>
        )}
        <button type="button" onClick={onCancel} className="ml-auto inline-flex min-h-[2.75rem] items-center px-2 text-[13px] font-semibold text-muted-foreground">
          Cancel
        </button>
      </div>
    </div>
  );
}
