"use client";

import { CircleAlert, CircleCheck, CloudUpload, ImagePlus, LoaderCircle, Music, RefreshCw, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { AiButton } from "@/features/ai/design/ai-button";
import { effectiveMaxVideoSeconds, IMAGE_MIME_TYPES, validateCreative } from "@/lib/ads-platform/creative-validation";
import { adMessage } from "@/lib/ads-platform/messages";
import type { CatalogFormat } from "@/lib/ads-platform/offer";
import { specOf } from "@/lib/ads-platform/media-spec";
import { AUDIO_ACCEPT, AUDIO_MAX_SECONDS, normalizeAudioMime, SLIDES_MAX, SLIDES_MIN, slideSeconds, slideshowProblems, type AudioMime } from "@/lib/ads-platform/slides";
import { cn } from "@/lib/utils";

import { Notice } from "./advertise-ui";
import { prepareCreativeFile } from "./creative-prep";
import type { UploadedCreative } from "./creative-step";
import { putWithProgress, readLocalMedia } from "./upload-client";

/**
 * 🔴 THE SLIDESHOW UPLOAD (0334 — owner, 2026-12-02: "users able to upload images slide up to 5 image … this only works for
 * reward video so users can use slides as video … a user who uploads slides can add external audio to the slide").
 *
 *   pick 2–5 images (each optimized in the browser like a single image ad, and checked against the same limits) → an optional
 *   track (MP3, M4A, AAC or WAV, up to 30 s and 10 MB) → "Upload slideshow": one ticket for every file, each PUT straight to
 *   storage with one progress bar, then the server checks every slide's and the track's real bytes and the content of every
 *   slide. Shows how long each slide will stay up (15 s shared by the slides).
 */

interface Slide {
  file: File;
  src: string;
  w: number;
  h: number;
}
interface Track {
  file: File;
  name: string;
  mime: AudioMime;
  seconds: number | null;
}

type Phase = { kind: "idle" } | { kind: "reading" } | { kind: "uploading"; progress: number; label: string } | { kind: "verifying" } | { kind: "error"; messages: string[] };

async function post<T>(path: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  try {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
    if (!res.ok || !json) return { ok: false, message: json?.message ?? adMessage("server") };
    return { ok: true, data: json };
  } catch {
    return { ok: false, message: "You appear to be offline. Please check your connection and try again." };
  }
}

/** The track's length from the local file (no upload). Null when the browser cannot read it — the server still checks it. */
function trackSeconds(file: File): Promise<number | null> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const a = document.createElement("audio");
    let done = false;
    const finish = (v: number | null) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      resolve(v);
    };
    window.setTimeout(() => finish(null), 10_000);
    a.preload = "metadata";
    a.onloadedmetadata = () => finish(Number.isFinite(a.duration) ? a.duration : null);
    a.onerror = () => finish(null);
    a.src = url;
  });
}

export function SlidesStep({
  format,
  current,
  ensureDraft,
  onUploaded,
}: {
  format: CatalogFormat;
  current: UploadedCreative | null;
  ensureDraft: () => Promise<string | null>;
  onUploaded: (c: UploadedCreative, local: { src: string; mediaType: "image" | "video"; slides?: string[] } | null) => void;
}) {
  const imagesId = useId();
  const audioId = useId();
  const imagesRef = useRef<HTMLInputElement>(null);
  const [slides, setSlides] = useState<Slide[]>([]);
  const [track, setTrack] = useState<Track | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [editing, setEditing] = useState(!(current?.mediaType === "slides"));
  const abortRef = useRef<AbortController | null>(null);
  const spec = specOf(format);
  // the object URLs handed to the preview are the wizard's to revoke; the rest are freed here
  const handedOver = useRef(false);
  const slidesRef = useRef(slides);
  slidesRef.current = slides;
  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (!handedOver.current) for (const s of slidesRef.current) URL.revokeObjectURL(s.src);
    },
    [],
  );

  const limits = {
    code: format.code,
    mediaTypes: format.media_types,
    maxDurationSeconds: effectiveMaxVideoSeconds(format.max_duration_seconds),
    maxFileBytes: format.max_file_bytes,
    maxWidth: format.max_width,
    maxHeight: format.max_height,
    minWidth: format.min_width,
    minHeight: format.min_height,
    aspectRatio: format.aspect_ratio,
    aspectTolerance: format.aspect_tolerance,
  };

  const addImages = async (files: File[]) => {
    const room = SLIDES_MAX - slides.length;
    if (room <= 0) return setPhase({ kind: "error", messages: [adMessage("slides_too_many")] });
    const take = files.slice(0, room);
    setPhase({ kind: "reading" });
    const added: Slide[] = [];
    const errors: string[] = [];
    for (const file of take) {
      if (!file.type.startsWith("image/")) {
        errors.push(adMessage("not_recognised"));
        continue;
      }
      const prepared = await prepareCreativeFile(file, "image", spec);
      if (!prepared.ok) {
        errors.push(adMessage(prepared.code));
        continue;
      }
      const local = await readLocalMedia(prepared.file);
      if (!local) {
        errors.push(adMessage("not_recognised"));
        continue;
      }
      const verdict = validateCreative(
        { formatCode: format.code, mediaType: "slides", mimeType: prepared.file.type, durationSeconds: null, fileSizeBytes: prepared.file.size, width: local.width, height: local.height, destinationUrl: null },
        limits,
      );
      if (verdict.status === "invalid") {
        const facts = { ...local, mediaType: "image", fileSizeBytes: prepared.file.size, ...limits };
        errors.push(...verdict.errors.map((c) => adMessage(c, facts)));
        continue;
      }
      added.push({ file: prepared.file, src: URL.createObjectURL(prepared.file), w: local.width, h: local.height });
    }
    if (files.length > room) errors.push(adMessage("slides_too_many"));
    setSlides((s) => [...s, ...added].slice(0, SLIDES_MAX));
    setPhase(errors.length ? { kind: "error", messages: [...new Set(errors)] } : { kind: "idle" });
  };

  const addTrack = async (file: File) => {
    const mime = normalizeAudioMime(file.type, file.name);
    const seconds = mime ? await trackSeconds(file) : null;
    const problems = slideshowProblems({ slides: SLIDES_MIN, audio: { bytes: file.size, seconds, mime } });
    if (problems.length) return setPhase({ kind: "error", messages: problems.map((c) => adMessage(c)) });
    setTrack({ file, name: file.name, mime: mime!, seconds });
    setPhase({ kind: "idle" });
  };

  const remove = (i: number) => {
    setSlides((s) => {
      const gone = s[i];
      if (gone) URL.revokeObjectURL(gone.src);
      return s.filter((_, j) => j !== i);
    });
  };

  const upload = async () => {
    const problems = slideshowProblems({ slides: slides.length, audio: track ? { bytes: track.file.size, seconds: track.seconds, mime: track.mime } : null });
    if (problems.length) return setPhase({ kind: "error", messages: problems.map((c) => adMessage(c)) });
    const campaignId = await ensureDraft();
    if (!campaignId) return;
    const [first, ...rest] = slides;
    const ticket = await post<{ creativeId: string; uploadUrl: string; slideUploadUrls: string[]; audioUploadUrl: string | null }>("/api/ads/advertiser/upload", {
      campaignId,
      mediaType: "slides",
      mimeType: first!.file.type,
      sizeBytes: first!.file.size,
      slides: rest.map((s) => ({ mimeType: s.file.type, sizeBytes: s.file.size })),
      audio: track ? { mimeType: track.mime, sizeBytes: track.file.size, seconds: track.seconds } : null,
    });
    if (!ticket.ok) return setPhase({ kind: "error", messages: [ticket.message] });
    const jobs: { url: string; body: File; type: string; label: string }[] = [
      { url: ticket.data.uploadUrl, body: first!.file, type: first!.file.type, label: "slide 1" },
      ...rest.map((s, i) => ({ url: ticket.data.slideUploadUrls[i] ?? "", body: s.file, type: s.file.type, label: `slide ${i + 2}` })),
      ...(track && ticket.data.audioUploadUrl ? [{ url: ticket.data.audioUploadUrl, body: track.file, type: track.mime, label: "audio" }] : []),
    ];
    if (jobs.some((j) => !j.url)) return setPhase({ kind: "error", messages: [adMessage("server")] });
    const total = jobs.reduce((n, j) => n + j.body.size, 0) || 1;
    let done = 0;
    abortRef.current = new AbortController();
    for (const j of jobs) {
      setPhase({ kind: "uploading", progress: done / total, label: j.label });
      const ok = await putWithProgress({
        url: j.url,
        body: j.body,
        contentType: j.type,
        signal: abortRef.current.signal,
        onProgress: (p) => setPhase({ kind: "uploading", progress: (done + p * j.body.size) / total, label: j.label }),
      });
      if (abortRef.current.signal.aborted) return setPhase({ kind: "idle" });
      if (!ok) return setPhase({ kind: "error", messages: [adMessage("upload_missing")] });
      done += j.body.size;
    }
    setPhase({ kind: "verifying" });
    const fin = await post<{ ok: boolean; messages: string[]; mediaUrl: string | null; facts: { width?: number; height?: number; fileSizeBytes?: number } }>("/api/ads/advertiser/upload/finalize", {
      creativeId: ticket.data.creativeId,
    });
    if (!fin.ok) return setPhase({ kind: "error", messages: [fin.message] });
    if (!fin.data.ok || !fin.data.mediaUrl) return setPhase({ kind: "error", messages: fin.data.messages.length ? fin.data.messages : [adMessage("creative_not_valid")] });
    setPhase({ kind: "idle" });
    setEditing(false);
    handedOver.current = true;
    onUploaded(
      {
        id: ticket.data.creativeId,
        mediaType: "slides",
        mediaUrl: fin.data.mediaUrl,
        thumbnailUrl: null,
        width: fin.data.facts.width ?? first!.w,
        height: fin.data.facts.height ?? first!.h,
        durationSeconds: null,
        sizeBytes: slides.reduce((n, s) => n + s.file.size, 0) + (track?.file.size ?? 0),
        slides: slides.map((s) => s.src),
        audio: !!track,
      },
      { src: first!.src, mediaType: "image", slides: slides.map((s) => s.src) },
    );
  };

  const working = phase.kind === "reading" || phase.kind === "uploading" || phase.kind === "verifying";
  const each = slideSeconds(Math.max(slides.length, 1));

  if (!editing && current?.mediaType === "slides") {
    return (
      <div className="mt-4 flex items-center gap-3 rounded-[1.4rem] bg-emerald-50/70 p-3.5 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-400/25">
        <span className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-card">
          {/* eslint-disable-next-line @next/next/no-img-element -- the local or published cover, small */}
          <img src={current.slides?.[0] ?? current.mediaUrl} alt="" className="h-full w-full object-cover" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[14px] font-semibold text-emerald-800">
            <CircleCheck className="h-4 w-4" aria-hidden /> Slideshow checked and ready
          </p>
          <p className="mt-0.5 text-[12.5px] text-emerald-900/70">
            {[current.slides ? `${current.slides.length} images · ${Math.round(slideSeconds(current.slides.length) * 100) / 100} s each` : "Slideshow", current.audio ? "with audio" : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <button type="button" onClick={() => setEditing(true)} className="inline-flex min-h-[2.75rem] items-center gap-1 px-2 text-[13px] font-semibold text-indigo-700 dark:text-indigo-300">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Replace
        </button>
      </div>
    );
  }

  return (
    <div className="mt-4">
      <input
        ref={imagesRef}
        id={imagesId}
        type="file"
        accept={IMAGE_MIME_TYPES.join(",")}
        multiple
        className="sr-only"
        disabled={working || slides.length >= SLIDES_MAX}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void addImages(files);
        }}
      />
      <input
        id={audioId}
        type="file"
        accept={AUDIO_ACCEPT}
        className="sr-only"
        disabled={working}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void addTrack(f);
        }}
      />

      <p className="text-[13px] text-muted-foreground">
        Add {SLIDES_MIN} to {SLIDES_MAX} images. They share 15 seconds and repeat — {slides.length >= SLIDES_MIN ? `each of your ${slides.length} shows for ${Math.round(each * 100) / 100} s` : "5 images show 3 s each, fewer show longer"}. Viewers can swipe through them or stop them.
      </p>

      <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
        {slides.map((s, i) => (
          <div key={s.src} className="relative aspect-[9/16] overflow-hidden rounded-xl bg-slate-100 ring-1 ring-inset ring-black/[0.06]">
            {/* eslint-disable-next-line @next/next/no-img-element -- the advertiser's own local file */}
            <img src={s.src} alt={`Slide ${i + 1}`} className="h-full w-full object-cover" />
            <span className="absolute left-1.5 top-1.5 rounded-full bg-black/55 px-1.5 text-[11px] font-bold text-white">{i + 1}</span>
            <button
              type="button"
              onClick={() => remove(i)}
              disabled={working}
              aria-label={`Remove slide ${i + 1}`}
              className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ))}
        {slides.length < SLIDES_MAX ? (
          <label
            htmlFor={imagesId}
            className={cn(
              "flex aspect-[9/16] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-indigo-200 bg-gradient-to-b from-white to-indigo-50/40 text-center text-[12px] font-semibold text-indigo-700 dark:border-indigo-400/30 dark:from-white/[0.02] dark:to-indigo-500/10 dark:text-indigo-300",
              working && "cursor-default opacity-60",
            )}
          >
            {phase.kind === "reading" ? <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden /> : <ImagePlus className="h-5 w-5" aria-hidden />}
            {slides.length ? "Add image" : "Add images"}
          </label>
        ) : null}
      </div>

      <div className="mt-3 flex items-center gap-3 rounded-[1.2rem] bg-slate-50 p-3 ring-1 ring-inset ring-black/[0.05] dark:bg-white/[0.04] dark:ring-white/10">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
          <Music className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold">{track ? track.name : "Audio (optional)"}</p>
          <p className="text-[12px] text-muted-foreground">
            {track ? `${track.seconds ? `${Math.round(track.seconds * 10) / 10} s · ` : ""}plays with the slides, cut at 15 s` : `MP3, M4A, AAC or WAV, up to ${AUDIO_MAX_SECONDS} s`}
          </p>
        </div>
        {track ? (
          <button type="button" onClick={() => setTrack(null)} disabled={working} aria-label="Remove audio" className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground">
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : (
          <label htmlFor={audioId} className={cn("inline-flex min-h-[2.5rem] cursor-pointer items-center rounded-full bg-indigo-50 px-3.5 text-[13px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300", working && "pointer-events-none opacity-60")}>
            Add audio
          </label>
        )}
      </div>

      {phase.kind === "uploading" || phase.kind === "verifying" ? (
        <div className="mt-4 rounded-[1.2rem] bg-indigo-50/50 p-4 text-center dark:bg-indigo-500/10">
          {phase.kind === "uploading" ? <CloudUpload className="mx-auto h-6 w-6 text-indigo-600" aria-hidden /> : <LoaderCircle className="mx-auto h-6 w-6 animate-spin text-indigo-600" aria-hidden />}
          <p className="mt-2 text-[14px] font-semibold">{phase.kind === "uploading" ? `Uploading ${phase.label}… ${Math.round(phase.progress * 100)}%` : "Checking your slides…"}</p>
          {phase.kind === "uploading" ? (
            <>
              <div className="mx-auto mt-3 h-1.5 max-w-xs overflow-hidden rounded-full bg-indigo-100" role="progressbar" aria-valuenow={Math.round(phase.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
                <div className="h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-500 transition-[width] duration-200" style={{ width: `${Math.round(phase.progress * 100)}%` }} />
              </div>
              <button type="button" onClick={() => abortRef.current?.abort()} className="mt-2 inline-flex min-h-[2.75rem] items-center gap-1 text-[13px] font-semibold text-muted-foreground">
                <X className="h-3.5 w-3.5" aria-hidden /> Cancel
              </button>
            </>
          ) : null}
        </div>
      ) : (
        <AiButton className="mt-4 w-full" onClick={() => void upload()} disabled={working || slides.length < SLIDES_MIN}>
          {slides.length < SLIDES_MIN ? `Add at least ${SLIDES_MIN} images` : `Upload slideshow (${slides.length} images${track ? " + audio" : ""})`}
        </AiButton>
      )}

      {phase.kind === "error" ? (
        <div className="mt-3 space-y-2">
          {phase.messages.map((m) => (
            <Notice key={m} icon={CircleAlert} tone="rose">
              {m}
            </Notice>
          ))}
        </div>
      ) : null}
    </div>
  );
}
