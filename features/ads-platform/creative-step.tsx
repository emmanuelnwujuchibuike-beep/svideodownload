"use client";

import { CircleAlert, CircleCheck, CloudUpload, Film, GalleryHorizontal, Globe, ImageUp, LoaderCircle, RefreshCw, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useId, useRef, useState } from "react";

import { AiButton } from "@/features/ai/design/ai-button";
import { effectiveMaxVideoSeconds, IMAGE_MIME_TYPES, validateCreative, VIDEO_MIME_TYPES } from "@/lib/ads-platform/creative-validation";
import { adMessage } from "@/lib/ads-platform/messages";
import { formatBytes, type CatalogFormat } from "@/lib/ads-platform/offer";
import { specOf } from "@/lib/ads-platform/media-spec";
import { cn } from "@/lib/utils";

import { Chip, Notice } from "./advertise-ui";
import { prepareCreativeFile, waitForProcessing } from "./creative-prep";
import { mediaTypeOf, posterFromVideo, putWithProgress, readLocalMedia } from "./upload-client";
import { VideoCoverPicker } from "./video-cover-picker";

/**
 * Step 4 — the upload, as simple as one tap.
 *
 *   pick → checked IN THE BROWSER against the admin's current limits (the same
 *   `validateCreative` the server runs), so a 21-second video or a 30 MB image
 *   is refused before a byte is sent → a signed PUT straight to Supabase with a
 *   progress bar → the server reads the real bytes and gives the verdict.
 *
 * The original file is shown from a local object URL — nothing is downloaded
 * to preview it.
 */

const SlidesStep = dynamic(() => import("./slides-step").then((m) => m.SlidesStep), { ssr: false });
// 0337: the website-only Apps Studio ad (features/ads-platform/link-step.tsx), loaded only when chosen
const LinkStep = dynamic(() => import("./link-step").then((m) => m.LinkStep), { ssr: false });

export interface UploadedCreative {
  id: string;
  /** 0337: "link" — a website-only Apps Studio ad (no file: the site's own preview) */
  mediaType: "image" | "video" | "slides" | "link";
  /** 0337: what the site says about itself — the wizard pre-fills the link and the words with it */
  site?: { url: string; title: string; description: string; siteName: string };
  /** 0334: a slideshow's slides as the preview shows them (local copies right after upload), and whether it has a track */
  slides?: string[] | null;
  audio?: boolean;
  mediaUrl: string;
  thumbnailUrl: string | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  sizeBytes: number | null;
}

type Phase =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "optimizing" }
  | { kind: "uploading"; progress: number }
  | { kind: "verifying" }
  | { kind: "processing" }
  /** owner 2026-12-03: "user should be able to select video cover" — the video waits here for its cover before uploading */
  | { kind: "cover"; file: File }
  | { kind: "error"; messages: string[] };

/** Past the page's wait (creative-prep PROCESSING_WAIT_MS) the transcode keeps going server-side. */
export const STILL_PROCESSING = "Your video is still being optimized. You can leave this page — it finishes on its own, and you'll see it here when you come back.";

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

export function CreativeStep({
  format,
  current,
  ensureDraft,
  onUploaded,
  recommended,
}: {
  format: CatalogFormat;
  current: UploadedCreative | null;
  ensureDraft: () => Promise<string | null>;
  onUploaded: (c: UploadedCreative, local: { src: string; mediaType: "image" | "video"; slides?: string[] } | null) => void;
  recommended: string | null;
}) {
  /*
    0334: a format that takes SLIDES (the reward formats) offers "Video" or "Slides" — a slideshow is uploaded by its own panel
    (slides-step.tsx, loaded only when chosen). Owner, 2026-12-02: "this only works for reward video so users can use slides as video".
  */
  const takesSlides = format.media_types.includes("slides");
  // 0337: Apps Studio also takes a website on its own
  const takesLink = format.media_types.includes("link");
  const [mode, setMode] = useState<"file" | "slides" | "link">(current?.mediaType === "slides" ? "slides" : current?.mediaType === "link" ? "link" : "file");
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [fileName, setFileName] = useState<string | null>(null);
  // the file the advertiser just chose, shown at once — the published copy follows a few seconds later
  const [localSrc, setLocalSrc] = useState<string | null>(null);

  const alive = useRef(true);
  useEffect(() => () => {
    alive.current = false;
    abortRef.current?.abort();
  }, []);
  const spec = specOf(format);

  const accept = [...(format.media_types.includes("image") ? IMAGE_MIME_TYPES : []), ...(format.media_types.includes("video") ? VIDEO_MIME_TYPES : [])].join(",");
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
    // 0208: a video may be sent larger than it is served when the server can transcode it
    maxUploadBytes: format.max_upload_bytes,
    videoProcessing: format.max_upload_bytes != null,
  };

  const choose = async (file: File) => {
    setFileName(file.name);
    setPhase({ kind: "checking" });
    const kind = mediaTypeOf(file);
    // 0209: a MOV (an iPhone's own format) is accepted when the server can transcode it; it is always converted to MP4
    if (file.type === "video/quicktime" && !limits.videoProcessing) return setPhase({ kind: "error", messages: [adMessage("quicktime")] });
    if (!kind) return setPhase({ kind: "error", messages: [adMessage("not_recognised")] });

    /*
      0208 — fitted, never refused for its size or shape:
        · an image is read from its header (no decode), refused only if it
          claims an unsafe pixel count, then — if it is larger or heavier than
          this format serves — resized IN A WORKER to the delivery size, same
          proportions, WebP (transparency kept). The upload is that copy.
        · a video is uploaded as made; if it is larger than served, the server
          has it transcoded (Cloudflare Stream) and this page waits for it.
    */
    const prepared = await prepareCreativeFile(file, kind, spec, () => setPhase({ kind: "optimizing" }));
    if (!prepared.ok) return setPhase({ kind: "error", messages: [adMessage(prepared.code)] });
    const upload = prepared.file;
    // size: an image as optimized; a video up to what may be uploaded for transcoding
    const sizeCap = kind === "video" && limits.videoProcessing ? Math.max(format.max_file_bytes, format.max_upload_bytes ?? 0) : format.max_file_bytes;
    if (upload.size > sizeCap) {
      return setPhase({ kind: "error", messages: [adMessage("file_too_large", { mediaType: kind, maxFileBytes: sizeCap })] });
    }
    const local = await readLocalMedia(upload);
    // a MOV this browser cannot open (desktop Chrome often can't) is still checked — by the server, from its bytes
    const isMov = upload.type === "video/quicktime";
    if (!local && !isMov) return setPhase({ kind: "error", messages: [adMessage("not_recognised")] });
    const verdict = local
      ? validateCreative(
          { formatCode: format.code, mediaType: kind, mimeType: upload.type, durationSeconds: local.durationSeconds, fileSizeBytes: upload.size, width: local.width, height: local.height, destinationUrl: null },
          limits,
        )
      : { status: "valid" as const, errors: [] as string[] };
    if (local && verdict.status === "invalid") {
      const facts = { ...local, mediaType: kind, fileSizeBytes: upload.size, ...limits };
      return setPhase({ kind: "error", messages: verdict.errors.map((c) => adMessage(c, facts)) });
    }

    // owner 2026-12-03: a video waits for its cover (VideoCoverPicker) — the upload starts from "Use this cover"
    if (kind === "video") return setPhase({ kind: "cover", file: upload });
    await send(upload, kind, null);
  };

  const send = async (upload: File, kind: "image" | "video", cover: Blob | null) => {
    setPhase({ kind: "checking" });
    const campaignId = await ensureDraft();
    if (!campaignId) return setPhase({ kind: "idle" });
    const ticket = await post<{ creativeId: string; uploadUrl: string; posterUploadUrl: string | null }>("/api/ads/advertiser/upload", {
      campaignId,
      mediaType: kind,
      mimeType: upload.type,
      sizeBytes: upload.size,
    });
    if (!ticket.ok) return setPhase({ kind: "error", messages: [ticket.message] });

    abortRef.current = new AbortController();
    setPhase({ kind: "uploading", progress: 0 });
    if (kind === "video" && ticket.data.posterUploadUrl) {
      const poster = cover ?? (await posterFromVideo(upload));
      if (poster) await putWithProgress({ url: ticket.data.posterUploadUrl, body: poster, contentType: poster.type || "image/webp", signal: abortRef.current.signal });
    }
    const ok = await putWithProgress({
      url: ticket.data.uploadUrl,
      body: upload,
      contentType: upload.type,
      signal: abortRef.current.signal,
      onProgress: (p) => setPhase({ kind: "uploading", progress: p }),
    });
    if (abortRef.current.signal.aborted) return setPhase({ kind: "idle" });
    if (!ok) return setPhase({ kind: "error", messages: [adMessage("upload_missing")] });

    setPhase({ kind: "verifying" });
    const fin = await post<{ ok: boolean; processing?: boolean; messages: string[]; mediaUrl: string | null; thumbnailUrl: string | null; facts: { width?: number; height?: number; durationSeconds?: number; fileSizeBytes?: number } }>(
      "/api/ads/advertiser/upload/finalize",
      { creativeId: ticket.data.creativeId },
    );
    if (!fin.ok) return setPhase({ kind: "error", messages: [fin.message] });
    let mediaUrl = fin.data.mediaUrl;
    let thumbnailUrl = fin.data.thumbnailUrl;
    if (fin.data.ok && fin.data.processing) {
      // the server is having Cloudflare Stream transcode it — wait here, slowly and boundedly
      setPhase({ kind: "processing" });
      const out = await waitForProcessing(ticket.data.creativeId, () => alive.current);
      if (out.state === "gone") return;
      if (out.state === "failed") return setPhase({ kind: "error", messages: out.messages.length ? out.messages : [adMessage("processing_failed")] });
      if (out.state === "waiting") return setPhase({ kind: "error", messages: [STILL_PROCESSING] });
      mediaUrl = out.mediaUrl;
      thumbnailUrl = out.thumbnailUrl ?? thumbnailUrl;
    }
    if (!fin.data.ok || !mediaUrl) return setPhase({ kind: "error", messages: fin.data.messages.length ? fin.data.messages : [adMessage("creative_not_valid")] });
    setPhase({ kind: "idle" });
    onUploaded(
      {
        id: ticket.data.creativeId,
        mediaType: kind,
        mediaUrl,
        thumbnailUrl,
        width: fin.data.facts.width ?? null,
        height: fin.data.facts.height ?? null,
        durationSeconds: fin.data.facts.durationSeconds ?? null,
        sizeBytes: fin.data.facts.fileSizeBytes ?? null,
      },
      (() => {
        const src = URL.createObjectURL(upload);
        if (kind === "image") setLocalSrc(src);
        return { src, mediaType: kind };
      })(),
    );
  };

  const working = phase.kind === "checking" || phase.kind === "optimizing" || phase.kind === "uploading" || phase.kind === "verifying" || phase.kind === "processing";
  // image and video only — slides have their own panel
  const fileTypes = format.media_types.filter((m) => m === "image" || m === "video");
  const mediaWord = fileTypes.length === 2 ? "image or video" : fileTypes[0] === "video" ? "video" : "image";

  const modes = [
    ["file", fileTypes.length === 2 ? "Image or video" : fileTypes[0] === "image" ? "Image" : "Video", Film] as const,
    ...(takesSlides ? [["slides", "Slides", GalleryHorizontal] as const] : []),
    ...(takesLink ? [["link", "Website only", Globe] as const] : []),
  ];
  const modeSwitch = modes.length > 1 ? (
    <div className={cn("mt-4 grid gap-1 rounded-full bg-slate-100 p-1 dark:bg-white/[0.06]", modes.length === 3 ? "grid-cols-3" : "grid-cols-2")} role="tablist" aria-label="Creative type">
      {modes.map(([m, label, Icon]) => (
        <button
          key={m}
          type="button"
          role="tab"
          aria-selected={mode === m}
          disabled={working}
          onClick={() => setMode(m)}
          className={cn(
            "inline-flex min-h-[2.5rem] items-center justify-center gap-1.5 rounded-full text-[14px] font-semibold transition",
            mode === m ? "bg-white text-indigo-700 shadow-sm dark:bg-white/15 dark:text-white" : "text-muted-foreground",
          )}
        >
          <Icon className="h-4 w-4" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  ) : null;

  if (takesLink && mode === "link") {
    return (
      <div className="mt-4">
        {modeSwitch}
        <LinkStep current={current} ensureDraft={ensureDraft} onUploaded={onUploaded} />
      </div>
    );
  }

  if (phase.kind === "cover") {
    return (
      <div className="mt-4">
        {modeSwitch}
        <VideoCoverPicker
          file={phase.file}
          onDone={(cover) => void send(phase.file, "video", cover)}
          onCancel={() => setPhase({ kind: "idle" })}
        />
      </div>
    );
  }

  if (takesSlides && mode === "slides") {
    return (
      <div className="mt-4">
        {modeSwitch}
        <SlidesStep format={format} current={current} ensureDraft={ensureDraft} onUploaded={onUploaded} />
      </div>
    );
  }

  return (
    <div className="mt-4">
      {modeSwitch}
      <div className={cn("flex flex-wrap gap-1.5", modes.length > 1 && "mt-4")}>
        <Chip tone="indigo">{fileTypes.length === 2 ? "Image or video" : fileTypes[0] === "video" ? "Video only" : "Image only"}</Chip>
        {recommended ? <Chip>{recommended} px</Chip> : null}
        <Chip>Up to {formatBytes(format.max_file_bytes)}</Chip>
        {format.media_types.includes("video") ? <Chip tone="amber">Video up to {effectiveMaxVideoSeconds(format.max_duration_seconds)} seconds</Chip> : null}
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={accept}
        className="sr-only"
        disabled={working}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void choose(f);
        }}
      />

      {current && current.mediaType !== "slides" && current.mediaType !== "link" && phase.kind === "idle" ? (
        <div className="mt-4 flex items-center gap-3 rounded-[1.4rem] bg-emerald-50/70 p-3.5 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-400/25">
          <span className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-card">
            {current.thumbnailUrl || current.mediaType === "image" || localSrc ? (
              // eslint-disable-next-line @next/next/no-img-element -- the validated public copy, small
              <img src={(localSrc ?? current.thumbnailUrl ?? current.mediaUrl)!} alt="" className="h-full w-full object-cover" />
            ) : null}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[14px] font-semibold text-emerald-800">
              <CircleCheck className="h-4 w-4" aria-hidden /> Creative checked and ready
            </p>
            <p className="mt-0.5 text-[12.5px] text-emerald-900/70">
              {[current.width && current.height ? `${current.width} × ${current.height}` : null, current.durationSeconds ? `${Math.round(current.durationSeconds * 10) / 10} s` : null, current.sizeBytes ? formatBytes(current.sizeBytes) : null].filter(Boolean).join(" · ")}
            </p>
          </div>
          <label htmlFor={inputId} className="inline-flex min-h-[2.75rem] cursor-pointer items-center gap-1 px-2 text-[13px] font-semibold text-indigo-700 dark:text-indigo-300">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Replace
          </label>
        </div>
      ) : (
        <label
          htmlFor={inputId}
          className={cn(
            "mt-4 flex min-h-[11rem] cursor-pointer flex-col items-center justify-center rounded-[1.6rem] border-2 border-dashed p-6 text-center transition-colors",
            working ? "cursor-default border-indigo-200 bg-indigo-50/40 dark:border-indigo-400/30 dark:bg-indigo-500/10" : "border-indigo-200 bg-gradient-to-b from-white to-indigo-50/40 hover:border-indigo-400 dark:border-indigo-400/30 dark:from-white/[0.02] dark:to-indigo-500/10",
          )}
        >
          {phase.kind === "uploading" ? (
            <div className="w-full max-w-xs">
              <CloudUpload className="mx-auto h-7 w-7 text-indigo-600" aria-hidden />
              <p className="mt-2 text-[14px] font-semibold">Uploading… {Math.round(phase.progress * 100)}%</p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-indigo-100" role="progressbar" aria-valuenow={Math.round(phase.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
                <div className="h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-500 transition-[width] duration-200" style={{ width: `${Math.round(phase.progress * 100)}%` }} />
              </div>
              <p className="mt-2 truncate text-[12px] text-muted-foreground">{fileName}</p>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  abortRef.current?.abort();
                }}
                className="mt-2 inline-flex min-h-[2.75rem] items-center gap-1 text-[13px] font-semibold text-muted-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden /> Cancel
              </button>
            </div>
          ) : working ? (
            <>
              <LoaderCircle className="h-7 w-7 animate-spin text-indigo-600" aria-hidden />
              <p className="mt-2 text-[14px] font-semibold">
                {phase.kind === "verifying" ? "Checking your file…" : phase.kind === "optimizing" ? "Optimizing your image…" : phase.kind === "processing" ? "Optimizing your video…" : "Reading your file…"}
              </p>
              {phase.kind === "optimizing" || phase.kind === "processing" ? (
                <p className="mt-1 max-w-xs text-[12px] text-muted-foreground">
                  {phase.kind === "processing"
                    ? "Resizing it for fast playback, keeping its proportions. This can take a few minutes — you can keep editing."
                    : "Resizing it for fast loading, keeping its proportions."}
                </p>
              ) : null}
            </>
          ) : (
            <>
              <ImageUp className="h-7 w-7 text-indigo-600" aria-hidden />
              <p className="mt-2 text-[15px] font-semibold">Choose your {mediaWord}</p>
              <p className="mt-1 text-[12.5px] text-muted-foreground">Any size or shape. We optimize it automatically and show it whole — never stretched or cropped.</p>
            </>
          )}
        </label>
      )}

      {phase.kind === "error" ? (
        <div className="mt-3 space-y-2">
          {phase.messages.map((m) => (
            <Notice key={m} icon={CircleAlert} tone="rose">
              {m}
            </Notice>
          ))}
          <AiButton variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
            Choose another file
          </AiButton>
        </div>
      ) : null}
    </div>
  );
}
