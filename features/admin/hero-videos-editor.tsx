"use client";

import { Clapperboard, Film, ImageIcon, Link2, Loader2, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";

import {
  HERO_IMAGE_MAX_SECONDS,
  HERO_IMAGE_MIN_SECONDS,
  HERO_IMAGE_SECONDS,
  HERO_POSTER_MAX_BYTES,
  HERO_SLIDE_KINDS,
  HERO_VIDEO_MAX_SECONDS,
  HERO_VIDEO_SLIDES,
  cleanMediaUrl,
  embedOnlyProblem,
  heroSlotLabel,
  measuredVideoProblem,
  normalizeHeroVideos,
  settingsProblem,
  sourceType,
  videoFileProblem,
  type HeroVideoSettings,
  type HeroVideoSlide,
} from "@/lib/hero-video/model";
import { sniffCodec } from "@/lib/hero-video/transcode-plan";
import { MEDIA_CACHE_CONTROL } from "@/lib/storage/cache-control";
import { putSigned } from "@/lib/storage/client-upload";
import { cn } from "@/lib/utils";

/**
 * Admin → Landing → Hero videos (owner, 2026-12-04: "I want admin to be able to upload videos as well"). The two videos
 * the landing, /downloads and the Frenz AI hero take turns with (lib/hero-video/model.ts).
 *
 * Each slot takes an UPLOAD (straight from this browser to Cloudflare R2; if R2 refuses or is not set up, the same file
 * goes to Supabase Storage instead — owner: "supabase as fallback incase r2 is full") or a pasted DIRECT link. Before
 * anything is stored the video is measured here, in a real <video>: its picture must decode in this browser (an HEVC
 * file does not in most), and it may run up to 30 s. A poster is cut from the video's first second automatically
 * (~1280 px WebP); another image can replace it. The two PICTURE slots (owner, 2026-12-11: "4 slides, two for image, two
 * for videos") take an image upload or a direct image link, and how many seconds it stays. Nothing is live until Save, and Save has the server check every link
 * again (app/api/admin/hero-videos/route.ts).
 */

type Store = "r2" | "supabase" | "link";
type Slot = HeroVideoSlide & { store?: Store };

const EMPTY: Slot = { video: "", poster: "", width: 0, height: 0, duration: 0 };

/** Load a video's metadata in a detached <video>. Resolves with its size and length, or an error to show. */
function measure(src: string): Promise<{ width: number; height: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "metadata";
    v.playsInline = true;
    const t = window.setTimeout(() => done(new Error("The video took too long to answer.")), 20_000);
    const done = (err: Error | null) => {
      window.clearTimeout(t);
      const out = { width: v.videoWidth, height: v.videoHeight, duration: v.duration };
      v.removeAttribute("src");
      v.load();
      if (err) reject(err);
      else resolve(out);
    };
    v.onloadedmetadata = () => done(null);
    v.onerror = () => done(new Error("This browser can't play that video. Use an MP4 (H.264) or WebM file."));
    v.src = src;
  });
}

/** Draw a frame (video at ~1 s, or an image) to a ≤1280 px WebP — JPEG where the browser cannot encode WebP. */
async function toPoster(source: CanvasImageSource, w: number, h: number): Promise<Blob> {
  const scale = Math.min(1, 1280 / Math.max(1, w));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't make a poster in this browser.");
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const encode = (type: string, q: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, q));
  for (const q of [0.82, 0.72, 0.6]) {
    let blob = await encode("image/webp", q);
    if (!blob || blob.type !== "image/webp") blob = await encode("image/jpeg", q + 0.05);
    if (blob && blob.size <= HERO_POSTER_MAX_BYTES) return blob;
  }
  throw new Error("The poster came out too large. Try a smaller image.");
}

function posterFromVideo(src: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    const t = window.setTimeout(() => reject(new Error("Couldn't read a frame for the poster.")), 20_000);
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(1, (v.duration || 1) * 0.1);
    };
    v.onseeked = () => {
      window.clearTimeout(t);
      toPoster(v, v.videoWidth, v.videoHeight).then(resolve, reject);
    };
    v.onerror = () => {
      window.clearTimeout(t);
      reject(new Error("Couldn't read a frame for the poster."));
    };
    v.src = src;
  });
}

/** Does the file play in every browser as it is? MP4 with H.264, or WebM. An iPhone's MOV, or HEVC, goes to the worker. */
async function playsEverywhere(file: File, type: string): Promise<boolean> {
  if (type === "video/webm") return true;
  if (type !== "video/mp4" && type !== "video/x-m4v") return false;
  const MB = 4 * 1024 * 1024;
  // the index (where the codec is named) sits at the start or the end of the file
  const parts = [file.slice(0, MB), file.slice(Math.max(0, file.size - MB))];
  const chunks = await Promise.all(parts.map(async (b) => new Uint8Array(await b.arrayBuffer())));
  return sniffCodec(chunks) === "h264";
}

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
/** A conversion that has not finished by now is reported, never polled forever. */
const CONVERT_GIVE_UP_MS = 10 * 60 * 1000;

/** Sign → PUT; R2 first, Supabase Storage when R2 refuses, cannot sign, or is not configured. */
async function store(kind: "video" | "poster" | "source", blob: Blob, onProgress?: (f: number) => void): Promise<{ url: string; backend: Store }> {
  const sign = async (backend?: "supabase") => {
    const res = await fetch("/api/admin/hero-videos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, contentType: blob.type, size: blob.size, ...(backend ? { backend } : {}) }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; backend?: "r2" | "supabase"; uploadUrl?: string; publicUrl?: string };
    if (!res.ok || !json.ok || !json.uploadUrl || !json.publicUrl || !json.backend) throw new Error(json.error ?? "Couldn't start the upload.");
    return json as { backend: "r2" | "supabase"; uploadUrl: string; publicUrl: string };
  };
  const put = (plan: { backend: "r2" | "supabase"; uploadUrl: string }) =>
    putSigned(
      plan.uploadUrl,
      blob,
      plan.backend === "r2" ? { "Content-Type": blob.type, "Cache-Control": MEDIA_CACHE_CONTROL } : { "content-type": blob.type, "cache-control": "max-age=31536000" },
      { onProgress },
    );
  const first = await sign();
  try {
    await put(first);
    return { url: first.publicUrl, backend: first.backend };
  } catch (e) {
    if (first.backend !== "r2") throw e;
    // R2 refused (full, down, a CORS change…): the same file to Supabase Storage
    onProgress?.(0);
    const second = await sign("supabase");
    await put(second);
    return { url: second.publicUrl, backend: second.backend };
  }
}

/** Where a saved video lives, read from its own URL (our uploads are always under hero-videos/). */
function storeOf(url: string): Store | undefined {
  if (!url) return undefined;
  if (url.includes("/storage/v1/object/public/")) return url.includes("/hero-videos/") ? "supabase" : "link";
  return url.includes("/hero-videos/") ? "r2" : "link";
}

const storeLabel: Record<Store, string> = { r2: "Cloudflare R2", supabase: "Supabase Storage (fallback — billed per view)", link: "external link" };

/**
 * `target` (owner 2026-12-13): "landing" edits the landing + Download page hero, "ai" the Frenz AI page's own — two
 * tabs, two saved rows (lib/hero-video/model.ts HERO_TARGETS). `borrowed`: the AI hero has never been saved, so it is
 * showing the landing's slides for now.
 */
export function HeroVideosEditor({ initial, target = "landing", borrowed = false }: { initial: HeroVideoSettings; target?: "landing" | "ai"; borrowed?: boolean }) {
  const where = target === "ai" ? "the Frenz AI page" : "the landing and the Download page";
  const [enabled, setEnabled] = useState(initial.enabled);
  const [slots, setSlots] = useState<Slot[]>(() => normalizeHeroVideos(initial).slides.map((s) => ({ ...s, store: storeOf(s.video || s.poster) })));
  const [busySlot, setBusySlot] = useState<number | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  /** What the busy slot is doing, when it is not a plain upload ("Converting…") */
  const [stage, setStage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [links, setLinks] = useState<{ video: string; poster: string }[]>(() => Array.from({ length: HERO_VIDEO_SLIDES }, () => ({ video: "", poster: "" })));
  const videoInputs = useRef<(HTMLInputElement | null)[]>([]);
  const posterInputs = useRef<(HTMLInputElement | null)[]>([]);

  const patch = (i: number, next: Partial<Slot>) => {
    setSlots((list) => list.map((s, j) => (j === i ? { ...s, ...next } : s)));
    setDirty(true);
  };

  const run = async (i: number, job: () => Promise<string>) => {
    setBusySlot(i);
    setProgress(null);
    setStage(null);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await job() });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Something went wrong." });
    } finally {
      setBusySlot(null);
      setProgress(null);
      setStage(null);
    }
  };

  const uploadVideo = (i: number, file: File) =>
    run(i, async () => {
      const problem = videoFileProblem(file);
      if (problem) throw new Error(problem);
      const type = sourceType(file);
      // an iPhone's MOV / HEVC: the original goes up, the worker makes the copy every browser plays (owner, 2026-12-04)
      if (!(await playsEverywhere(file, type))) return convert(i, file, type);
      const local = URL.createObjectURL(file);
      try {
        const m = await measure(local);
        const bad = measuredVideoProblem(m);
        if (bad) throw new Error(bad);
        const posterBlob = await posterFromVideo(local);
        const video = await store("video", file, (f) => setProgress(Math.round(f * 100)));
        const poster = await store("poster", posterBlob);
        patch(i, { video: video.url, poster: poster.url, width: m.width, height: m.height, duration: Math.round(m.duration * 100) / 100, store: video.backend });
        return `${heroSlotLabel(i)} uploaded to ${storeLabel[video.backend]} — ${m.width}×${m.height}, ${m.duration.toFixed(1)} s, ${(file.size / 1048576).toFixed(1)} MB. Press Save to publish.`;
      } finally {
        URL.revokeObjectURL(local);
      }
    });

  /** Upload the original, have the worker convert it (H.264 MP4 + poster), and fill the slot with the result. */
  const convert = async (i: number, file: File, type: string): Promise<string> => {
    setStage(null);
    const original = await store("source", file.slice(0, file.size, type), (f) => setProgress(Math.round(f * 100)));
    setProgress(null);
    setStage("Converting…");
    const start = await fetch("/api/admin/hero-videos/convert", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: original.url, backend: original.backend }),
    });
    const started = (await start.json().catch(() => ({}))) as { ok?: boolean; error?: string; id?: string };
    if (!start.ok || !started.ok || !started.id) throw new Error(started.error ?? "Couldn't start the conversion.");
    const until = Date.now() + CONVERT_GIVE_UP_MS;
    while (Date.now() < until) {
      await sleep(3000);
      const res = await fetch(`/api/admin/hero-videos/convert?id=${started.id}`, { cache: "no-store" });
      const job = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string | null; state?: string; result?: HeroVideoSlide | null };
      if (!res.ok || !job.ok) throw new Error(job.error ?? "Lost track of the conversion. Upload the video again.");
      if (job.state === "failed") throw new Error(job.error ?? "The conversion failed.");
      if (job.state === "done" && job.result) {
        const r = job.result;
        patch(i, { ...r, store: original.backend });
        return `${heroSlotLabel(i)} converted for every browser and saved to ${storeLabel[original.backend]} — ${r.width}×${r.height}, ${r.duration.toFixed(1)} s. Press Save to publish.`;
      }
    }
    throw new Error("The conversion is taking too long. Try again, or export the video as MP4 (H.264).");
  };

  const uploadPoster = (i: number, file: File) =>
    run(i, async () => {
      if (!file.type.startsWith("image/")) throw new Error("Pick an image for the poster.");
      const bmp = await createImageBitmap(file);
      const blob = await toPoster(bmp, bmp.width, bmp.height);
      bmp.close();
      const poster = await store("poster", blob);
      patch(i, { poster: poster.url });
      return `${heroSlotLabel(i)} poster replaced (${Math.round(blob.size / 1024)} kB). Press Save to publish.`;
    });

  /** A picture slot: the picture made ≤1280 px WebP (the poster pipeline) and stored like a poster. */
  const uploadPicture = (i: number, file: File) =>
    run(i, async () => {
      if (!file.type.startsWith("image/")) throw new Error("Pick an image (JPEG, PNG or WebP).");
      const bmp = await createImageBitmap(file);
      const { width, height } = bmp;
      const blob = await toPoster(bmp, width, height);
      bmp.close();
      const scale = Math.min(1, 1280 / Math.max(1, width));
      const picture = await store("poster", blob);
      patch(i, { poster: picture.url, width: Math.round(width * scale), height: Math.round(height * scale), store: picture.backend });
      return `${heroSlotLabel(i)} uploaded to ${storeLabel[picture.backend]} (${Math.round(blob.size / 1024)} kB). Press Save to publish.`;
    });

  const applyPictureLink = (i: number) =>
    run(i, async () => {
      const url = cleanMediaUrl(links[i]?.poster);
      if (!url) throw new Error("Paste the picture's direct https:// link.");
      const page = embedOnlyProblem(url);
      if (page) throw new Error(page);
      const size = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => reject(new Error("That link didn't open as an image here."));
        img.src = url;
      });
      patch(i, { poster: url, ...size, store: "link" });
      return `${heroSlotLabel(i)} shows here — ${size.width}×${size.height}. Save checks the link from the server too.`;
    });

  const applyLinks = (i: number) =>
    run(i, async () => {
      const video = cleanMediaUrl(links[i]?.video);
      const poster = cleanMediaUrl(links[i]?.poster);
      if (!video) throw new Error("Paste the video's direct https:// link.");
      const page = embedOnlyProblem(video);
      if (page) throw new Error(page);
      if (!poster) throw new Error("Paste a poster image link too (a still of the video, ideally under 200 kB).");
      const m = await measure(video);
      const bad = measuredVideoProblem(m);
      if (bad) throw new Error(bad);
      patch(i, { video, poster, width: m.width, height: m.height, duration: Math.round(m.duration * 100) / 100, store: "link" });
      return `${heroSlotLabel(i)} plays here — ${m.width}×${m.height}, ${m.duration.toFixed(1)} s. Save checks both links from the server too.`;
    });

  const save = async () => {
    const next = { enabled, slides: slots.map(({ store: _s, ...s }) => s) };
    const problem = settingsProblem(normalizeHeroVideos(next));
    if (problem) {
      setMsg({ ok: false, text: problem });
      return;
    }
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/hero-videos", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...next, target }) });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; settings?: HeroVideoSettings };
      if (!res.ok || !json.ok || !json.settings) throw new Error(json.error ?? "Couldn't save.");
      setEnabled(json.settings.enabled);
      setDirty(false);
      setMsg({ ok: true, text: json.settings.enabled ? `Saved. ${where[0]!.toUpperCase()}${where.slice(1)} show these slides now.` : `Saved. The hero slides are off on ${where} — it keeps its usual hero.` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save." });
    } finally {
      setSaving(false);
    }
  };

  const ratios = slots.filter((s) => (s.video || s.poster) && s.width && s.height).map((s) => s.width / s.height);
  const mismatch = ratios.length >= 2 && ratios.some((r) => Math.abs(r / ratios[0]! - 1) > 0.08);

  return (
    <section className="mt-8 rounded-2xl border border-border p-4">
      <h3 className="flex items-center gap-2 font-semibold">
        <Clapperboard className="h-4 w-4" aria-hidden /> {target === "ai" ? "Frenz AI page hero" : "Landing & Download page hero"}
      </h3>
      {borrowed ? (
        <p className="mt-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          The AI page is showing the landing&apos;s slides until you save its own here.
        </p>
      ) : null}
      <p className="mt-1 text-xs text-muted-foreground">
        Four slides take turns at the top of {where}, in this order: Video 1, Picture 1, Video 2, Picture 2. The other page has its own
        tab, so one can play videos while the other shows only pictures — leave the video slots empty for a lighter, faster pictures-only
        hero. A video plays to its end, a picture stays for the seconds you pick, then the next one. Empty slots are skipped. Always muted
        until a visitor taps the speaker. Up to {HERO_VIDEO_MAX_SECONDS} s each. Any phone video works — an iPhone&apos;s MOV/HEVC is converted
        for every browser automatically (about a minute). Best: 1080×1920 vertical. Uploads go to Cloudflare R2, or to Supabase Storage if R2
        refuses.
      </p>

      <label className="mt-4 flex items-center gap-3 text-sm font-semibold">
        <input
          type="checkbox"
          className="h-5 w-5 accent-primary"
          checked={enabled}
          onChange={(e) => {
            setEnabled(e.target.checked);
            setDirty(true);
          }}
        />
        Show the hero slides (off = the pages keep the wave / robot hero)
      </label>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {slots.map((s, i) =>
          HERO_SLIDE_KINDS[i] === "image" ? (
            <div key={i} className="rounded-xl border border-border p-3">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <ImageIcon className="h-4 w-4" aria-hidden /> {heroSlotLabel(i)}
                {s.store && s.poster ? <span className="text-xs font-normal text-muted-foreground">· {storeLabel[s.store]}</span> : null}
              </p>
              <div className="mt-2 overflow-hidden rounded-lg bg-black" style={{ aspectRatio: s.width && s.height ? `${s.width} / ${s.height}` : "16 / 9" }}>
                {s.poster ? (
                  // eslint-disable-next-line @next/next/no-img-element -- an admin preview of an uploaded file
                  <img src={s.poster} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-white/60">No picture</div>
                )}
              </div>
              {s.poster ? (
                <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                  Shows for
                  <select
                    value={s.duration || HERO_IMAGE_SECONDS}
                    onChange={(e) => patch(i, { duration: Number(e.target.value) })}
                    className="min-h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                    aria-label={`${heroSlotLabel(i)} seconds on screen`}
                  >
                    {Array.from({ length: HERO_IMAGE_MAX_SECONDS - HERO_IMAGE_MIN_SECONDS + 1 }, (_, k) => HERO_IMAGE_MIN_SECONDS + k).map((sec) => (
                      <option key={sec} value={sec}>
                        {sec} s
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  ref={(el) => {
                    posterInputs.current[i] = el;
                  }}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void uploadPicture(i, f);
                  }}
                />
                <button type="button" disabled={busySlot !== null} onClick={() => posterInputs.current[i]?.click()} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                  {busySlot === i ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
                  {s.poster ? "Replace picture" : "Upload picture"}
                </button>
                {s.poster ? (
                  <button type="button" disabled={busySlot !== null} onClick={() => patch(i, { ...EMPTY, store: undefined })} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold text-rose-500 disabled:opacity-50">
                    <Trash2 className="h-4 w-4" aria-hidden /> Remove
                  </button>
                ) : null}
              </div>
              <details className="mt-3">
                <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Link2 className="h-3.5 w-3.5" aria-hidden /> Or use a direct link
                </summary>
                <div className="mt-2 grid gap-2">
                  <input
                    type="url"
                    inputMode="url"
                    placeholder="https://…/picture.webp"
                    value={links[i]?.poster ?? ""}
                    onChange={(e) => setLinks((l) => l.map((x, j) => (j === i ? { ...x, poster: e.target.value } : x)))}
                    className="min-h-10 rounded-lg border border-border bg-background px-3 text-sm"
                    aria-label={`${heroSlotLabel(i)} image link`}
                  />
                  <button type="button" disabled={busySlot !== null} onClick={() => void applyPictureLink(i)} className="inline-flex min-h-10 w-fit items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-50">
                    Check and use this link
                  </button>
                </div>
              </details>
            </div>
          ) : (
          <div key={i} className="rounded-xl border border-border p-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Film className="h-4 w-4" aria-hidden /> {heroSlotLabel(i)}
              {s.store ? <span className="text-xs font-normal text-muted-foreground">· {storeLabel[s.store]}</span> : null}
            </p>
            <div className="mt-2 overflow-hidden rounded-lg bg-black" style={{ aspectRatio: s.width && s.height ? `${s.width} / ${s.height}` : "16 / 9" }}>
              {s.video ? (
                <video key={s.video} src={s.video} poster={s.poster || undefined} controls muted playsInline preload="none" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-white/60">No video</div>
              )}
            </div>
            {s.video ? (
              <p className="mt-1 break-all text-[11px] text-muted-foreground">
                {s.width}×{s.height} · {s.duration ? `${s.duration.toFixed(1)} s` : "length unknown"}
              </p>
            ) : null}

            <div className="mt-3 flex flex-wrap gap-2">
              <input
                ref={(el) => {
                  videoInputs.current[i] = el;
                }}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,.mov,.m4v"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void uploadVideo(i, f);
                }}
              />
              <input
                ref={(el) => {
                  posterInputs.current[i] = el;
                }}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void uploadPoster(i, f);
                }}
              />
              <button type="button" disabled={busySlot !== null} onClick={() => videoInputs.current[i]?.click()} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                {busySlot === i ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
                {busySlot === i && stage ? stage : busySlot === i && progress !== null ? `Uploading ${progress}%` : s.video ? "Replace video" : "Upload video"}
              </button>
              <button type="button" disabled={busySlot !== null || !s.video} onClick={() => posterInputs.current[i]?.click()} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-50">
                <ImageIcon className="h-4 w-4" aria-hidden /> Replace poster
              </button>
              {s.video ? (
                <button type="button" disabled={busySlot !== null} onClick={() => patch(i, { ...EMPTY, store: undefined })} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold text-rose-500 disabled:opacity-50">
                  <Trash2 className="h-4 w-4" aria-hidden /> Remove
                </button>
              ) : null}
            </div>

            <details className="mt-3">
              <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <Link2 className="h-3.5 w-3.5" aria-hidden /> Or use a direct link
              </summary>
              <div className="mt-2 grid gap-2">
                <input
                  type="url"
                  inputMode="url"
                  placeholder="https://…/video.mp4"
                  value={links[i]?.video ?? ""}
                  onChange={(e) => setLinks((l) => l.map((x, j) => (j === i ? { ...x, video: e.target.value } : x)))}
                  className="min-h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  aria-label={`${heroSlotLabel(i)} direct link`}
                />
                <input
                  type="url"
                  inputMode="url"
                  placeholder="https://…/poster.webp"
                  value={links[i]?.poster ?? ""}
                  onChange={(e) => setLinks((l) => l.map((x, j) => (j === i ? { ...x, poster: e.target.value } : x)))}
                  className="min-h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  aria-label={`${heroSlotLabel(i)} poster image link`}
                />
                <button type="button" disabled={busySlot !== null} onClick={() => void applyLinks(i)} className="inline-flex min-h-10 w-fit items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-50">
                  Check and use these links
                </button>
                <p className="text-[11px] text-muted-foreground">A YouTube, TikTok, Instagram or Drive page is not a video file and is refused — download it and upload it above.</p>
              </div>
            </details>
          </div>
          ),
        )}
      </div>

      {mismatch ? <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">The slides have different shapes. The frame takes the first slide&apos;s shape, so the others are cropped to fill it (never stretched).</p> : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={saving || busySlot !== null || !dirty} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {saving ? "Checking links and saving…" : "Save"}
        </button>
        {msg ? (
          <p role="status" className={cn("text-sm", msg.ok ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500")}>
            {msg.text}
          </p>
        ) : null}
      </div>
    </section>
  );
}
