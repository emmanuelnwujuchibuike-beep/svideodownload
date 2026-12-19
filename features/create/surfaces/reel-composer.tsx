"use client";

import { Clapperboard, ChevronLeft, Images, Loader2, Music2, Pause, Play, RotateCcw, Video, Volume2, VolumeX, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import {
  REEL_RULES,
  publishComposition,
  useCaptionDraft,
  useComposerMedia,
  useComposerScrollLock,
} from "@/features/create/composer-core";
import { CreateDone } from "@/features/create/surfaces/post-composer";
import { toast } from "@/features/ui/toast";
import { haptic } from "@/lib/motion/haptics";
import { CAPTION_MAX_CHARS, CAPTION_MAX_WORDS, clampWords, countWords } from "@/lib/social/caption";
import { cn } from "@/lib/utils";
import { UploadAheadStrip } from "@/features/create/upload-ahead-strip";

/**
 * /create/reel — the REEL surface.
 *
 * Instagram-led: a black, media-first, full-bleed 9:16 stage with a light
 * chrome-over-video header and a single "Share" commit — nothing like the
 * Post surface's light, text-first Facebook sheet. The Facebook half of the
 * blend shows up in the explicit labelled controls (a named header, a real
 * captioned field with a counter, plainly-worded actions) rather than IG's
 * icon-only minimalism.
 *
 * Video-only and single-item by product rule (REEL_RULES): the feed/reels
 * split means any album — and anything that isn't a video — publishes to the
 * FEED, never Reels. Enforcing that at pick time is why this surface refuses
 * a photo outright instead of accepting it and silently publishing the user's
 * "Reel" as a feed post.
 *
 * The video is `object-contain` and never cropped — the same never-crop rule
 * the Reels player itself follows.
 */
export function ReelComposer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  useComposerScrollLock();
  const media = useComposerMedia(REEL_RULES);
  const { items, active, err } = media;
  const { caption, setCaption, clearDraft } = useCaptionDraft("reel");
  const captionWords = countWords(caption);

  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState<string | null>(null);
  const [doneUrl, setDoneUrl] = useState<string | null>(null);

  /*
    Feature 15 Part 7 — arriving from a Sound Page's (or the reel-viewer's
    sound row's) "Use this sound" via `?sound=<id>`. Fetched rather than
    trusted from the URL alone, so a stale/foreign/deleted id just shows
    nothing to attach instead of a broken chip — the reel still publishes
    fine either way.
  */
  const soundIdParam = searchParams.get("sound");
  const [sound, setSound] = useState<{ id: string; title: string; artistLabel: string; audioUrl: string | null } | null>(null);
  /*
    THE SOUND EDITOR (owner, 2026-11-01: "Using sound should show an editor side where users can mute existing sound").
    The video's own sound is muted by default — the picked sound replaces it, as before (0308) — and one switch keeps it
    under the sound instead (0314: the worker mixes the two). Preview plays the sound over the video from the start, with
    the video's own sound as set, so the creator hears the result before posting.
  */
  const [keepOriginal, setKeepOriginal] = useState(false);
  // owner 2026-12-19: covered for anyone who hasn't turned mature posts on (sexual content is never allowed)
  const [mature, setMature] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const previewVideo = useRef<HTMLVideoElement | null>(null);
  const previewAudio = useRef<HTMLAudioElement | null>(null);
  const stopPreview = () => {
    setPreviewing(false);
    previewAudio.current?.pause();
    if (previewVideo.current) previewVideo.current.muted = true;
  };
  const startPreview = () => {
    const v = previewVideo.current;
    const a = previewAudio.current;
    if (!v || !a) return;
    haptic("selection");
    setPreviewing(true);
    v.currentTime = 0;
    a.currentTime = 0;
    v.muted = !keepOriginal;
    void v.play().catch(() => {});
    void a.play().catch(() => setPreviewing(false));
  };
  // the switch while previewing: heard at once
  useEffect(() => {
    if (previewing && previewVideo.current) previewVideo.current.muted = !keepOriginal;
  }, [keepOriginal, previewing]);
  useEffect(() => {
    if (!soundIdParam) return;
    let alive = true;
    fetch(`/api/sounds/${soundIdParam}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (alive && s) setSound({ id: s.id, title: s.title, artistLabel: s.artistLabel, audioUrl: typeof s.audioUrl === "string" ? s.audioUrl : null });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [soundIdParam]);

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    // reset the input only once the picked video is held in memory (composer-core accept — iOS may drop its temp copy)
    const input = e.currentTarget;
    void media.accept(input.files).finally(() => {
      input.value = "";
    });
  };

  const publish = async () => {
    if (!active || busy) return;
    setBusy(true);
    media.setErr(null);
    haptic("selection");
    try {
      stopPreview();
      const res = await publishComposition({ items, caption, destination: "reel", soundId: sound?.id, keepOriginalAudio: keepOriginal, mature, onProgress: setBusyText });
      clearDraft();
      setDoneUrl(res.link);
      router.refresh();
    } catch (e) {
      media.setErr(e instanceof Error ? e.message : "Network error.");
    } finally {
      setBusy(false);
      setBusyText(null);
    }
  };

  if (doneUrl) {
    return (
      <CreateDone
        dark
        title="Your Reel is live"
        subtitle="It's live in Reels and on your profile."
        onShare={async () => {
          try {
            if (navigator.share) await navigator.share({ title: "Check out my reel on Frenz", url: doneUrl });
            else {
              await navigator.clipboard.writeText(doneUrl);
              toast("Link copied.", "success");
            }
          } catch {
            /* cancelled */
          }
        }}
        onCopy={() => {
          // Owner, 2026-08-18: "post link... copied to show a link copied
          // prompt" — this button gave zero feedback of any kind before.
          navigator.clipboard
            ?.writeText(doneUrl)
            .then(() => toast("Link copied.", "success"))
            .catch(() => toast("Couldn't copy the link.", "error"));
        }}
        onDone={() => router.push("/reels")}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-black text-white">
      <input ref={galleryRef} type="file" accept="video/*" onChange={onPick} className="sr-only" aria-hidden tabIndex={-1} />
      <input ref={cameraRef} type="file" accept="video/*" capture="user" onChange={onPick} className="sr-only" aria-hidden tabIndex={-1} />

      {/* Header — chrome over the stage */}
      <header className="flex shrink-0 items-center gap-2 px-3 pt-[max(var(--frenz-safe-top),0.5rem)] pb-2">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Back"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 transition hover:bg-white/20"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <h1 className="flex-1 text-[17px] font-bold tracking-tight">New reel</h1>
        {active ? (
          <button
            type="button"
            onClick={publish}
            disabled={busy}
            className="inline-flex h-9 min-w-[84px] items-center justify-center gap-1.5 rounded-full bg-white px-4 text-sm font-bold text-black transition hover:opacity-90 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Share"}
          </button>
        ) : null}
      </header>

      {/* Stage */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4 pb-3">
        {active ? (
          <div className="relative flex h-full w-full max-w-[min(100%,calc((100vh-13rem)*9/16))] items-center justify-center overflow-hidden rounded-2xl bg-neutral-950 ring-1 ring-white/10">
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <video key={active.id} ref={previewVideo} src={active.display} className="h-full w-full object-contain" autoPlay muted loop playsInline controls />
            {/* A video is already uploading — see upload-ahead.ts. */}
            <UploadAheadStrip itemId={active.id} />
            <button
              type="button"
              onClick={() => media.remove(active.id)}
              className="absolute right-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-lg bg-black/60 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-black/80"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Replace
            </button>
          </div>
        ) : (
          <div className="flex w-full max-w-sm flex-col items-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/15">
              <Clapperboard className="h-9 w-9 text-white" />
            </span>
            <p className="mt-4 text-lg font-bold">Make a reel</p>
            <p className="mt-1 text-center text-sm text-white/60">A single full-screen video. Photos and albums go to the feed.</p>

            <div className="mt-6 grid w-full grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-white/10 py-5 text-sm font-semibold ring-1 ring-white/10 transition hover:bg-white/15"
              >
                <Video className="h-6 w-6" /> Record
              </button>
              <button
                type="button"
                onClick={() => galleryRef.current?.click()}
                className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-white/10 py-5 text-sm font-semibold ring-1 ring-white/10 transition hover:bg-white/15"
              >
                <Images className="h-6 w-6" /> Gallery
              </button>
            </div>
            <p className="mt-4 text-center text-[11px] text-white/40">Videos up to 100 MB</p>
          </div>
        )}
      </div>

      {/* Caption + commit */}
      {active ? (
        <div className="shrink-0 border-t border-white/10 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3">
          <div className="relative">
            {/*
              🔴 250 WORDS, NOT 300 CHARACTERS (owner, 2026-08-23) — same change
              as post-composer.tsx; see its note. `rows` grows with the text so
              a caption written as paragraphs is readable while it is typed,
              capped at 6 so the Publish control stays above the keyboard on a
              phone. Enter has always inserted a newline here; RichText's
              `whitespace-pre-line` is what finally makes those breaks show up
              on the reel.
            */}
            <textarea
              value={caption}
              onChange={(e) => setCaption(clampWords(e.target.value))}
              maxLength={CAPTION_MAX_CHARS}
              rows={Math.min(6, Math.max(2, caption.split("\n").length))}
              placeholder="Write a caption…"
              className="w-full resize-none rounded-2xl bg-white/10 px-4 py-3 pb-6 pr-14 text-sm text-white outline-none ring-1 ring-white/10 placeholder:text-white/40 focus:ring-2 focus:ring-white/30"
            />
            <span
              className={cn(
                "pointer-events-none absolute bottom-2.5 right-3 text-[10px] tabular-nums",
                captionWords >= CAPTION_MAX_WORDS ? "font-semibold text-amber-300" : "text-white/40",
              )}
            >
              {captionWords}/{CAPTION_MAX_WORDS} words
            </span>
          </div>

          {sound ? (
            <section aria-label="Sound" className="mt-2 rounded-2xl bg-white/[0.06] p-3 ring-1 ring-inset ring-white/10">
              <div className="flex items-center gap-2">
                <Music2 className="h-4 w-4 shrink-0 text-white/70" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-white/90">
                  {sound.title} · {sound.artistLabel}
                </span>
                {sound.audioUrl && active ? (
                  <button
                    type="button"
                    onClick={previewing ? stopPreview : startPreview}
                    aria-pressed={previewing}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[12px] font-semibold text-white transition active:scale-95"
                  >
                    {previewing ? <Pause className="h-3.5 w-3.5" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
                    {previewing ? "Stop" : "Preview"}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    stopPreview();
                    setSound(null);
                  }}
                  aria-label="Remove sound"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {/* the video's own sound: muted (the sound replaces it) or kept under the sound (0314: mixed) */}
              <button
                type="button"
                role="switch"
                aria-checked={keepOriginal}
                onClick={() => {
                  haptic("selection");
                  setKeepOriginal((k) => !k);
                }}
                className="mt-2 flex min-h-11 w-full items-center justify-between gap-3 text-left"
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold text-white/90">
                    {keepOriginal ? <Volume2 className="h-3.5 w-3.5" aria-hidden /> : <VolumeX className="h-3.5 w-3.5" aria-hidden />}
                    Your video&apos;s sound
                  </span>
                  <span className="mt-0.5 block text-[11px] text-white/50">{keepOriginal ? "Plays under the added sound." : "Muted — only the added sound plays."}</span>
                </span>
                <span aria-hidden className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors", keepOriginal ? "bg-[#7B5CF0]" : "bg-white/20")}>
                  <span className={cn("absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-[left]", keepOriginal ? "left-[22px]" : "left-0.5")} />
                </span>
              </button>
              {sound.audioUrl ? <audio ref={previewAudio} src={sound.audioUrl} loop preload="none" /> : null}
            </section>
          ) : null}

          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-white/40">
            <Music2 className="h-3 w-3" /> Cover is taken from the first frame
          </p>
          <label className="mt-3 flex min-h-11 cursor-pointer items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-white/90">Mature content</span>
              <span className="mt-0.5 block text-[11px] text-white/50">Non-sexual nudity, suggestive or violent. Covered for people who haven&apos;t turned mature posts on.</span>
            </span>
            <input type="checkbox" checked={mature} onChange={(e) => setMature(e.target.checked)} className="h-5 w-5 shrink-0" />
          </label>

          {err ? <p className="mt-2 text-sm text-rose-400">{err}</p> : null}
          {busyText ? <p className="mt-2 text-sm text-white/70">{busyText}</p> : null}

          <button
            type="button"
            onClick={publish}
            disabled={busy}
            className={cn(
              "bg-brand mt-3 inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-bold text-white transition hover:opacity-95 disabled:opacity-50",
            )}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clapperboard className="h-4 w-4" />}
            {busy ? (busyText ?? "Sharing…") : "Share Reel"}
          </button>
        </div>
      ) : err ? (
        <p className="shrink-0 px-4 pb-[max(env(safe-area-inset-bottom),1rem)] text-center text-sm text-rose-400">{err}</p>
      ) : null}
    </div>
  );
}
