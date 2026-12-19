"use client";

import Link from "next/link";
import { Aperture, Eye, EyeOff, Film, Flag, Heart, Images, Loader2, Lock, MessageCircle, Pencil, Plus, Send, Trash2, X, MoreHorizontal } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { exQuiet } from "@/features/sub/ui";
import { haptic } from "@/lib/motion/haptics";
import { WATERMARK_CORNER_SECONDS, WATERMARK_CORNERS } from "@/lib/media/watermark-mark-geometry";
import type { OfferMembership } from "@/lib/sub/offer";
import { cn, formatCompactNumber } from "@/lib/utils";

import { claimOpening, fresh, type Opened, openedCache } from "./opened-cache";
import { forgetSubPosts, loadSubPosts, SUB_POSTS_FRESH_MS, subPostsLoadedAt } from "./sub-posts-cache";
import { InquireCard } from "./inquire-card";
import { CreatorSubscribeCard } from "./subscribe-card";
import { profilePath } from "@/lib/social/profile-url";
import type { SubOption } from "@/lib/sub/pricing";
import { CommentGiftCard } from "@/features/gift/comment-gift-card";
import { BLUR_COVER, ROUNDED_CLIP } from "@/features/sub/blur-frame";
import { BlurredClip } from "@/features/sub/blurred-clip";
import { SendSubPostSheet } from "@/features/sub/send-sub-post-sheet";
import { BlurLevelPicker } from "@/features/sub/blur-level-picker";
import { BLUR_FRAME_CLASS, blurClass, normalizeBlurLevel, type BlurLevel } from "@/lib/sub/blur-level";
import type { CommentGift } from "@/lib/gift/comment-gifts";
import { PostGiftButton } from "@/features/gift/post-gift-button";
import type { GiftRecipient } from "@/features/gift/gift-sheet";

// reporting exclusive content (Frenz Exclusive Part 2): the shared sheet, loaded only when opened
const ReportSheet = dynamic(() => import("@/features/social/report-sheet").then((m) => m.ReportSheet), { ssr: false });

/**
 * SUB POSTS — a creator's subscriber-only gallery and the private viewer
 * (owner briefs 2026-10-11).
 *
 * What a viewer without access gets from the server: covers, dates and item
 * counts. Never a caption, a media key or a URL — the lock here is a picture of
 * the server's decision, not the protection itself.
 *
 * The viewer has no URL of its own and no share, copy-link, repost or embed
 * action: a post opens only here. Its media links come from the server per open,
 * expire in five minutes, and are dropped when the viewer closes.
 *
 * Capture protection, honestly: a web app cannot block screenshots or screen
 * recording on any platform. What this does is real but limited — the content is
 * covered the moment the app is hidden or loses focus (app switcher, another
 * app on top), long-press save / drag / the context menu / picture-in-picture /
 * the download control are off, and a light watermark names the viewer. See
 * docs/SUB_MONETIZATION.md for what needs a native app.
 */

interface Card {
  id: string;
  caption: string | null;
  coverUrl: string | null;
  items: number;
  hasVideo: boolean;
  createdAt: string;
  /** a subscriber's page arrives already opened — a tap shows the post at once (2026-10-12) */
  open?: Opened;
  /** the ~480 px private preview (0237) — what the tile loads, instead of the original */
  thumbUrl?: string | null;
  /** 0248, only ever sent to the creator or a subscriber: hidden = non-subscribers do not know it exists */
  audience?: "locked" | "hidden";
  /** Part 4, creator only: Frenzsave took it down — shown marked, never opened */
  removed?: true;
  /** 0261: Mature (18+) */
  mature?: true;
  /** 0261: Mature, and this viewer hasn't confirmed they're 18+ — the server sent no media, preview, caption or cover */
  ageLocked?: true;
  matureOff?: true;
  /** 0263: for a viewer without access, the post's tiny blurred preview (a data URL) — never the file */
  blurUrl?: string;
  /** 0305: a locked video's blurred clip, for a viewer without access */
  blurVideoUrl?: string;
  /** 0307: how blurry the creator wants the locked preview (the look for visitors, the setting for the creator) */
  blurLevel?: string;
}

// 0261: the age check loads only when a Mature post is tapped
const AgeGateSheet = dynamic(() => import("@/features/age/age-gate-sheet").then((m) => m.AgeGateSheet), { ssr: false });

// posts opened in this tab (memory only) — shared with the Exclusive feed since Part 15 (opened-cache.ts)

export interface SubQuoteView {
  priceCents: number;
  feeCents: number;
  totalCents: number;
  feePercent: number;
  periodDays: number;
  /** 0277: the prepaid durations on offer, each with its promotion (lib/sub/pricing.ts subOptions) */
  options?: SubOption[];
}

export function SubGallery({ creatorId, creatorName, quote, inquiry, signedIn, loginNext, onCompose, onAccess }: { creatorId: string; creatorName: string; quote: SubQuoteView | null; inquiry?: boolean; signedIn: boolean; loginNext: string; onCompose?: () => void; onAccess?: (subscribed: boolean) => void }) {
  const [state, setState] = useState<{ posts: Card[]; access: boolean; isCreator: boolean; next: string | null; ready: boolean; accessUntil?: string | null; membership?: OfferMembership; totals?: { images: number; videos: number } } | null>(null);
  // the tab's "for paid subscribers only" notice gives way to "You're subscribed" (2026-10-12)
  useEffect(() => {
    if (state) onAccess?.(state.access && !state.isCreator);
  }, [state, onAccess]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // 0261: the age check, opened from a Mature post; a confirmed adult reloads the page of posts once
  const [ageGate, setAgeGate] = useState(false);
  const [reload, setReload] = useState(0);

  /*
    The tiles' private links last five minutes (lib/sub/posts.ts), but the page stays mounted: an iPhone that wakes, or
    a tab brought back, redraws its images from links that have lapsed, R2 refuses them, and Safari paints "?" in every
    tile (owner, 2026-10-30). So the page is read again on return once its links are near their end, and once when a
    private tile fails to load; a tile that fails again right after shows its plain frame, never the broken icon.
  */
  const loadedAt = useRef(0);
  const healedAt = useRef(0);
  const [deadThumbs, setDeadThumbs] = useState<ReadonlySet<string>>(() => new Set());
  const refreshLinks = useCallback(() => {
    forgetSubPosts(creatorId);
    setReload((n) => n + 1);
  }, [creatorId]);

  // once per creator, shared with the tab warm-up and kept four minutes (sub-posts-cache.ts) — no polling
  useEffect(() => {
    let cancelled = false;
    void loadSubPosts(creatorId)
      .then((j) => {
        if (cancelled) return;
        loadedAt.current = subPostsLoadedAt(creatorId) ?? Date.now();
        setDeadThumbs(new Set());
        setState(j as NonNullable<typeof state>);
      })
      .catch(() => !cancelled && setState({ posts: [], access: false, isCreator: false, next: null, ready: false }));
    return () => {
      cancelled = true;
    };
  }, [creatorId, reload]);

  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible" && loadedAt.current && Date.now() - loadedAt.current > SUB_POSTS_FRESH_MS) refreshLinks();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pageshow", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pageshow", back);
    };
  }, [refreshLinks]);

  const thumbFailed = (id: string) => {
    if (Date.now() - healedAt.current > 60_000) {
      healedAt.current = Date.now();
      refreshLinks();
    } else setDeadThumbs((s) => new Set(s).add(id));
  };

  /*
    Once the covers are on screen and the browser is idle, the FIRST post's first photo is fetched
    into the cache, so opening it is instant — one file, never the whole gallery.
  */
  useEffect(() => {
    const first = state?.posts[0]?.open?.media[0];
    if (!first || first.kind !== "image") return;
    const go = () => {
      const img = new Image();
      img.decoding = "async";
      img.src = first.url;
    };
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(go, { timeout: 2500 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(go, 1200);
    return () => clearTimeout(t);
  }, [state?.posts]);

  /*
    Older VIDEO posts have no preview (only a browser can draw a video's first frame — no ffmpeg on
    Vercel, nothing on the worker). When the CREATOR opens their own tab, once idle, their browser makes
    one per such post, uploads it privately and saves it — once; every tile then loads instantly for
    everyone. Shown at once here from the local image.
  */
  const backfilling = useRef(false);
  // 0306: and the blurred clips older locked videos lack — two per session, on idle (features/sub/blur-clip-backfill.ts)
  useEffect(() => {
    if (state?.isCreator) void import("@/features/sub/blur-clip-backfill").then((m) => m.backfillBlurClips()).catch(() => {});
  }, [state?.isCreator]);
  useEffect(() => {
    if (!state?.isCreator || backfilling.current) return;
    const todo = state.posts.filter((p) => !p.thumbUrl && !p.coverUrl && p.open?.media[0]?.kind === "video");
    if (!todo.length) return;
    backfilling.current = true;
    const run = async () => {
      const { makeThumbFromVideoUrl } = await import("@/lib/media/make-thumb");
      for (const p of todo) {
        const media = p.open!.media[0]!;
        const t = await makeThumbFromVideoUrl(media.url);
        if (!t.blob) continue;
        const plan = await fetch("/api/sub/posts/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "image", ext: "jpg" }) }).then((r) => r.json()).catch(() => null);
        if (!plan?.ok) continue;
        const put = await fetch(plan.uploadUrl as string, { method: "PUT", body: t.blob, headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" } }).catch(() => null);
        if (!put?.ok) continue;
        const saved = await fetch(`/api/sub/posts/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idx: 0, thumbKey: plan.key, width: t.width, height: t.height }) }).catch(() => null);
        if (!saved?.ok) continue;
        const local = URL.createObjectURL(t.blob);
        setState((cur) => (cur ? { ...cur, posts: cur.posts.map((x) => (x.id === p.id ? { ...x, thumbUrl: local } : x)) } : cur));
        forgetSubPosts(creatorId);
      }
    };
    const go = () => void run().catch(() => {});
    if ("requestIdleCallback" in window) window.requestIdleCallback(go, { timeout: 4000 });
    else setTimeout(go, 1500);
  }, [state, creatorId]);

  const more = async () => {
    if (!state?.next || loadingMore) return;
    setLoadingMore(true);
    const j = await fetch(`/api/sub/posts?creator=${creatorId}&before=${encodeURIComponent(state.next)}`).then((r) => r.json()).catch(() => null);
    setLoadingMore(false);
    if (j) setState((s) => (s ? { ...s, posts: [...s.posts, ...j.posts], next: j.next } : s));
  };

  const removed = useCallback((id: string) => {
    forgetSubPosts(creatorId);
    setState((s) => (s ? { ...s, posts: s.posts.filter((p) => p.id !== id) } : s));
  }, [creatorId]);

  if (!state) {
    return (
      <div className="grid grid-cols-3 gap-1.5" aria-busy="true" aria-label="Loading subscriber posts">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="aspect-[4/5] animate-pulse rounded-2xl bg-black/[0.05] motion-reduce:animate-none dark:bg-white/[0.06]" />
        ))}
      </div>
    );
  }

  return (
    <div>
      {/* Part 4: ONE card for every visitor — the offer, a renewal, "you're subscribed" or "not taking subscriptions" (lib/sub/offer.ts) */}
      {!state.isCreator ? inquiry && state.membership?.state !== "active" ? <InquireCard creatorId={creatorId} creatorName={creatorName} signedIn={signedIn} returnPath={loginNext} /> : <CreatorSubscribeCard creatorId={creatorId} creatorName={creatorName} quote={quote} membership={state.membership} signedIn={signedIn} returnPath={loginNext} /> : null}

      {/* Owner 2026-10-17: a non-subscriber sees what the creator has made here (counted on the server, hidden posts excluded) */}
      {!state.access && !state.isCreator && state.totals && state.totals.images + state.totals.videos > 0 ? (
        <p className="mb-2 flex items-center gap-3 px-1 text-[13px] font-semibold text-foreground/80" aria-label={`${state.totals.videos} videos and ${state.totals.images} photos for subscribers`}>
          <span className="inline-flex items-center gap-1.5">
            <Film className="h-4 w-4 text-primary" aria-hidden />
            {state.totals.videos.toLocaleString()} {state.totals.videos === 1 ? "video" : "videos"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Images className="h-4 w-4 text-primary" aria-hidden />
            {state.totals.images.toLocaleString()} {state.totals.images === 1 ? "photo" : "photos"}
          </span>
        </p>
      ) : null}

      {state.isCreator && onCompose ? (
        <button type="button" onClick={onCompose} className={cn(exQuiet, "mb-3 w-full justify-center")}>
          <Plus className="h-4 w-4" aria-hidden /> New subscriber post
        </button>
      ) : null}

      {/* the creator's header over their grid (ProfileExclusive.dc.html): the count and Manage (paid subscribers, in Members) */}
      {state.isCreator && state.ready ? (
        <div className="frenz-ui mb-2.5 mt-1 flex items-baseline justify-between px-1">
          <h2 className="m-0 flex items-center gap-2 font-heading text-lg font-bold text-frenz-ink">
            Exclusive posts <span className="font-body text-sm font-semibold text-frenz-muted">{state.posts.length}{state.next ? "+" : ""}</span>
          </h2>
          <Link href="/members" prefetch={false} className="min-h-11 content-center text-sm font-bold text-frenz-blue">
            Manage
          </Link>
        </div>
      ) : null}

      {/*
        design/Exclusive.dc.html (owner, 2026-10-18): a visitor WITHOUT access sees "Exclusive posts N" and
        two columns of heavily blurred tiles — the server's blurred preview (0263), never the file — each
        with a lock and what it holds, then "See everything", which takes them to the subscribe card.
      */}
      {state.ready && !state.access && !state.isCreator && state.posts.length ? (
        <LockedGrid posts={state.posts} more={!!state.next} />
      ) : !state.ready ? (
        <p className="py-8 text-center text-[13px] text-muted-foreground">Subscriber posts arrive with the next update.</p>
      ) : state.posts.length ? (
        <ul className="-mx-4 grid grid-cols-3 gap-0.5 sm:mx-0 sm:gap-1">
          {state.posts.map((p, idx) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => (state.access && p.matureOff ? void (window.location.href = "/account/personalization") : state.access && p.ageLocked ? setAgeGate(true) : state.access && !p.removed ? setOpen(p.id) : void 0)}
                disabled={!!p.removed}
                aria-label={p.removed ? "Removed by Frenzsave. Under review." : state.access && p.ageLocked ? "Mature (18+). Confirm your age to open." : state.access ? `Open subscriber post${p.caption ? `: ${p.caption.slice(0, 60)}` : ""}` : p.mature ? "Mature (18+). Subscriber only." : "Subscriber only. Subscribe to unlock."}
                className={cn("relative block aspect-[3/4] w-full bg-frenz-fill transition active:scale-[0.98] sm:rounded-lg motion-reduce:active:scale-100", ROUNDED_CLIP, BLUR_FRAME_CLASS)}
              >
                {!state.access && p.blurVideoUrl ? (
                  /* a locked video PLAYS blurred to a non-subscriber, ahead of any still cover (owner, 2026-10-29: "auto
                     play … like normal feed but blurred on unsubscriber") — a tiny clip, no detail to recover, at the
                     creator's blur level (0307) */
                  <BlurredClip src={p.blurVideoUrl} poster={p.blurUrl ?? p.coverUrl} level={p.blurLevel} className={BLUR_COVER} />
                ) : state.access && p.coverUrl ? (
                  /* an old post's cover, SHARP only for the creator and subscribers — a visitor sees the post's own blurred
                     preview (owner, 2026-10-30: "the old pattern of using cover picture instead of the blur") */
                  // eslint-disable-next-line @next/next/no-img-element -- the creator's PUBLIC cover, never the private file
                  <img src={p.coverUrl} alt="" loading={idx < 9 ? "eager" : "lazy"} decoding="async" draggable={false} className="h-full w-full object-cover" />
                ) : p.thumbUrl && !deadThumbs.has(p.id) ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a five-minute private link to the small preview
                  <img src={p.thumbUrl} alt="" loading={idx < 9 ? "eager" : "lazy"} decoding="async" draggable={false} onError={() => thumbFailed(p.id)} onContextMenu={(e) => e.preventDefault()} className="pointer-events-none h-full w-full object-cover" />
                ) : p.blurVideoUrl ? (
                  /* 0305: a locked video plays blurred to a non-subscriber — a tiny clip, no detail to recover */
                  <BlurredClip src={p.blurVideoUrl} poster={p.blurUrl} level={p.blurLevel} className={BLUR_COVER} />
                ) : p.blurUrl || p.coverUrl ? (
                  /* 0263 (owner, REQUIRED): a non-subscriber's tile is the server's tiny blurred preview, scaled
                     up and blurred again at the creator's level — the only picture of the post they ever receive. An
                     old post with only a cover shows that cover blurred the same way, never sharp. */
                  // eslint-disable-next-line @next/next/no-img-element -- an inline data URL (already blurred on the server), or an old cover
                  <img src={p.blurUrl ?? p.coverUrl ?? undefined} alt="" aria-hidden draggable={false} className={cn("pointer-events-none", BLUR_COVER, blurClass(p.blurLevel))} />
                ) : null}
                {/* 🔴 COVER FIRST (owner 2026-10-12: "not supposed to load the media when loading the cover"):
                    a tile shows the public cover or the small private preview and NEVER the original photo or
                    video — the media loads when the post is opened (and the first one is pre-loaded once the
                    covers are up, below). */}
                {/* Part 4: the creator sees every tile's audience; a subscriber sees only the Hidden mark */}
                {state.access && (state.isCreator || p.audience === "hidden") && !p.removed ? (
                  <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-semibold text-white" title={p.audience === "hidden" ? "Visitors don't know this post exists" : "Visitors see a locked tile"}>
                    {p.audience === "hidden" ? <EyeOff className="h-3 w-3" aria-hidden /> : <Lock className="h-3 w-3" aria-hidden />}
                    {/* "Subs" — the design's tag for a subscribers-only post; Hidden stays Hidden */}
                    {p.audience === "hidden" ? "Hidden" : "Subs"}
                  </span>
                ) : null}
                {p.removed ? (
                  <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/70 px-2 text-center text-white">
                    <Flag className="h-4 w-4" aria-hidden />
                    <span className="text-[10.5px] font-semibold leading-tight">Removed by Frenzsave</span>
                  </span>
                ) : null}
                {!state.access ? (
                  <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/35 text-white">
                    <Lock className="h-5 w-5" aria-hidden />
                    <span className="text-[10.5px] font-bold uppercase tracking-[0.08em]">Subscriber only</span>
                  </span>
                ) : p.ageLocked ? (
                  <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-frenz-ink/80 px-2 text-center text-white">
                    <span className="text-[15px] font-extrabold">18+</span>
                    <span className="text-[10.5px] font-semibold leading-tight">Confirm your age</span>
                  </span>
                ) : null}
                {/* 0261: every Mature tile carries its mark, for the creator and an adult subscriber too */}
                {p.mature && !p.ageLocked ? <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-extrabold text-white">18+</span> : null}
                <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full bg-black/45 px-1.5 py-0.5 text-[10.5px] font-semibold text-white">
                  {p.hasVideo ? <Film className="h-3 w-3" aria-hidden /> : <Images className="h-3 w-3" aria-hidden />}
                  {p.items > 1 ? p.items : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-10 text-center text-[13.5px] text-muted-foreground">{state.isCreator ? "Nothing for subscribers yet. Your first post goes here." : "No subscriber posts yet."}</p>
      )}

      {state.next ? (
        <button type="button" onClick={() => void more()} disabled={loadingMore} className={cn(exQuiet, "mt-3 w-full justify-center")}>
          {loadingMore ? "Loading…" : "Show more"}
        </button>
      ) : null}

      {ageGate ? (
        <AgeGateSheet
          onClose={() => setAgeGate(false)}
          onVerified={() => {
            setAgeGate(false);
            forgetSubPosts(creatorId);
            setReload((n) => n + 1);
          }}
        />
      ) : null}
      {open ? <PrivateViewer postId={open} giftTo={{ userId: creatorId, name: creatorName, avatarUrl: null }} initial={state.posts.find((p) => p.id === open)?.open ?? null} isCreator={state.isCreator} blurLevel={state.posts.find((p) => p.id === open)?.blurLevel} onBlurLevel={(id, blurLevel) => { forgetSubPosts(creatorId); setState((st) => (st ? { ...st, posts: st.posts.map((x) => (x.id === id ? { ...x, blurLevel } : x)) } : st)); }} onClose={() => setOpen(null)} onDeleted={(id) => { removed(id); setOpen(null); }} onEdited={(id, caption) => { forgetSubPosts(creatorId); setState((st) => (st ? { ...st, posts: st.posts.map((x) => (x.id === id ? { ...x, caption, ...(x.open ? { open: { ...x.open, caption } } : {}) } : x)) } : st)); }} /> : null}
    </div>
  );
}

/** The private viewer: a portal with no URL, no share action, covered whenever the app is not in front. */
export function PrivateViewer({ postId, initial, isCreator, blurLevel, onBlurLevel, onClose, onDeleted, onEdited, giftTo = null }: { postId: string; initial: Opened | null; isCreator: boolean; /** 0307: the post's current blur level, for the creator's setting */ blurLevel?: string; onBlurLevel?: (id: string, level: BlurLevel) => void; onClose: () => void; onDeleted: (id: string) => void; onEdited?: (id: string, caption: string | null) => void; /** the creator, for a sticker gift from the comments (owner, 2026-10-28) */ giftTo?: GiftRecipient | null }) {
  // already opened by the gallery (or earlier in this tab) and still valid: shown at once, no second check
  const [data, setData] = useState<Opened | null>(() => (fresh(openedCache.get(postId)) ? openedCache.get(postId)! : fresh(initial) ? initial : null));
  const [index, setIndex] = useState(0);
  // each item's real shape (measured on load) and the stage's — decides fill vs show-whole
  const [shapes, setShapes] = useState<Record<number, number>>({});
  const [stageRatio, setStageRatio] = useState<number | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const read = () => el.clientHeight && setStageRatio(el.clientWidth / el.clientHeight);
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, [data]);
  const [error, setError] = useState<string | null>(null);
  const [covered, setCovered] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // 0305: the creator sends this post into chats — each viewer's card is gated on its own
  const [sharing, setSharing] = useState(false);
  // Part 3 (0248): the creator switches who may know this post exists
  const [audience, setAudience] = useState<"locked" | "hidden" | null>(null);
  const [savingAudience, setSavingAudience] = useState(false);
  // 0307: the creator sets how blurry visitors see this post (owner, 2026-10-30)
  const [blurOpen, setBlurOpen] = useState(false);
  const [level, setLevel] = useState<BlurLevel>(() => normalizeBlurLevel(blurLevel));
  const [savingLevel, setSavingLevel] = useState(false);
  const [levelNote, setLevelNote] = useState<string | null>(null);
  const saveLevel = async (next: BlurLevel) => {
    if (next === level || savingLevel) return;
    setSavingLevel(true);
    setLevelNote(null);
    const res = await fetch(`/api/sub/posts/${postId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ blurLevel: next }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { blurLevel?: string; remaking?: boolean; error?: string } | null;
    setSavingLevel(false);
    if (!res?.ok) return setLevelNote(j?.error ?? "Couldn't change the blur.");
    // what the server stored — before 0310 a slider position is kept as its band
    const stored = normalizeBlurLevel(j?.blurLevel ?? next);
    setLevel(stored);
    setDraftLevel(stored);
    onBlurLevel?.(postId, stored);
    haptic("selection");
    setLevelNote(j?.remaking ? "Saved. Visitors' previews are being made again at the new size — a moment." : "Saved. Visitors see it this way now.");
  };
  /*
    The slider moves freely and saves ONCE, when the finger has rested (0310 — owner, 2026-10-30: "drag it to the right
    to increase and drag to left to reduce"): saving every step would send a request per pixel and freeze the slider
    while each one ran.
  */
  const [draftLevel, setDraftLevel] = useState<BlurLevel>(() => normalizeBlurLevel(blurLevel));
  const saveTimer = useRef<number | null>(null);
  const dragLevel = (next: BlurLevel) => {
    setDraftLevel(next);
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void saveLevel(next), 600);
  };
  useEffect(() => () => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
  }, []);
  // Part 4: the creator edits the caption in place (server: own published post only, plain text)
  const [editing, setEditing] = useState<string | null>(null);
  const [savingCaption, setSavingCaption] = useState(false);
  const saveCaption = async () => {
    if (editing === null) return;
    setSavingCaption(true);
    const res = await fetch(`/api/sub/posts/${postId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ caption: editing }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { caption?: string | null; error?: string } | null;
    setSavingCaption(false);
    if (!res?.ok) return setError(j?.error ?? "Couldn't save the caption.");
    setData((d) => (d ? { ...d, caption: j?.caption ?? null } : d));
    openedCache.delete(postId);
    onEdited?.(postId, j?.caption ?? null);
    setEditing(null);
    haptic("selection");
  };
  const toggleAudience = async (current: "locked" | "hidden") => {
    const next = current === "hidden" ? "locked" : "hidden";
    setSavingAudience(true);
    const res = await fetch(`/api/sub/posts/${postId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ audience: next }) }).catch(() => null);
    setSavingAudience(false);
    if (res?.ok) {
      setAudience(next);
      haptic("selection");
    } else setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't change who can see it.");
  };
  const dataRef = useRef(data);
  dataRef.current = data;
  const reported = useRef(false);

  const load = useCallback(async () => {
    setError(null);
    // Part 15: the feed may have started this exact request at the first touch — claimed once, else asked now
    const res = await (claimOpening(postId) ?? fetch(`/api/sub/posts/${postId}`, { cache: "no-store" }).catch(() => null));
    const j = (await res?.json().catch(() => null)) as (Opened & { error?: string }) | null;
    if (!res?.ok || !j) {
      setData(null);
      setError(j?.error ?? "This post couldn't be opened.");
      return;
    }
    openedCache.set(postId, j);
    setData(j);
  }, [postId]);

  useEffect(() => {
    if (!dataRef.current) void load();
  }, [load]);

  /*
    Owner, 2026-11-01: "exclusive videos I made show black like they're broken, and tapping shows the play sign with a
    line through it — when I leave the app and come back it plays". That glyph is iOS refusing the video's link (a
    five-minute private link that ran out, or was handed over close to its end); coming back fetched fresh links. So a
    video that fails to load fetches fresh links ONCE per open and plays — no leaving the app needed.
  */
  const relinked = useRef(false);
  const relinkOnce = useCallback(() => {
    if (relinked.current) return;
    relinked.current = true;
    openedCache.delete(postId);
    void load();
  }, [load, postId]);

  // lock the page behind the viewer while it is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // cover on hide / blur; on return, uncover — and fetch fresh links if these expired
  useEffect(() => {
    const hide = () => setCovered(true);
    const show = () => {
      if (document.visibilityState !== "visible" || !document.hasFocus()) return;
      setCovered(false);
      const d = dataRef.current;
      if (d && Date.parse(d.expiresAt) - Date.now() < 30_000) void load();
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? hide() : show());
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", hide);
    window.addEventListener("focus", show);
    window.addEventListener("pagehide", hide);
    /*
      Screenshot shortcuts (owner 2026-10-11). The ONLY capture signal a browser
      gets: Print Screen (Windows, often keyup only), Cmd+Shift+3/4/5 (Mac) and
      Win+Shift+S (Windows Snip, when the browser sees it). Phones send nothing.
      The content is covered at once and the creator is told (lib/sub/capture.ts);
      one report per open, the server de-duplicates again.
    */
    const report = (kind: "print_screen" | "mac_shortcut" | "snip_shortcut") => {
      setCovered(true);
      if (isCreator || reported.current) return;
      reported.current = true;
      void fetch(`/api/sub/posts/${postId}/capture`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind }), keepalive: true }).catch(() => {});
    };
    const captureKind = (e: KeyboardEvent) =>
      e.key === "PrintScreen" || e.code === "PrintScreen" ? ("print_screen" as const) : e.metaKey && e.shiftKey && ["Digit3", "Digit4", "Digit5"].includes(e.code) ? ("mac_shortcut" as const) : e.metaKey && e.shiftKey && e.code === "KeyS" ? ("snip_shortcut" as const) : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      const k = captureKind(e);
      if (k) report(k);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = captureKind(e);
      if (k) report(k);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", hide);
      window.removeEventListener("focus", show);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [load, onClose, isCreator, postId]);

  const del = async () => {
    if (!window.confirm("Delete this subscriber post and its files?")) return;
    haptic("selection");
    setDeleting(true);
    const res = await fetch(`/api/sub/posts/${postId}`, { method: "DELETE" }).catch(() => null);
    setDeleting(false);
    if (res?.ok) onDeleted(postId);
    else setError("Couldn't delete it.");
  };

  const block = (e: React.SyntheticEvent) => e.preventDefault();

  const many = (data?.media.length ?? 0) > 1;

  /*
    Shown like the History player (owner 2026-10-12): the media fills the screen edge to edge,
    full WIDTH always (owner 2026-10-12: "supposed to reach full width"), its height from
    its own shape up to the screen — a very tall photo is trimmed top and bottom rather than
    shrunk into side bars. It starts BELOW the safe area (status bar,
    Dynamic Island) and ends above the home indicator — it never goes behind them. The top
    bar floats over the media; several items swipe sideways like a carousel. The viewer's
    corner-hopping watermark (viewer's handle + the creator's profile link) rides on the media.
  */
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Subscriber post" className="fixed inset-0 z-[80] bg-black text-white" onContextMenu={block}>
      <div ref={stageRef} className="absolute inset-x-0 bottom-[env(safe-area-inset-bottom)] top-[var(--frenz-safe-top,0px)] select-none overflow-hidden [-webkit-touch-callout:none] [-webkit-user-select:none]" onDragStart={block}>
        {error ? (
          <p className="flex h-full items-center justify-center px-6 text-center text-[14px] text-white/80">{error}</p>
        ) : !data ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-white/60" aria-label="Loading" />
          </div>
        ) : (
          <div
            className="flex h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            onScroll={(e) => {
              const el = e.currentTarget;
              const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
              if (i !== index) setIndex(i);
            }}
          >
            {data.media.map((m, i) => {
              /*
                FULL WIDTH, LIKE THE HISTORY PLAYER (owner 2026-10-12: "this viewer isn't showing in full width").
                The slide is the whole stage; the media FILLS it (object-cover) when its shape is close to the
                screen's — a phone video, a portrait photo — and is shown whole (contain) only when it is truly
                different (a landscape clip). The shape is MEASURED from the media itself once it loads, so a
                post with no stored size (every older video) is never letterboxed by a guess.
              */
              const known = m.width && m.height ? m.width / m.height : null;
              const r = shapes[i] ?? known;
              const fill = !r || !stageRatio || Math.abs(r - stageRatio) / stageRatio <= 0.28;
              const fit = fill ? "object-cover" : "object-contain";
              const measure = (w: number, h: number) => w && h && setShapes((cur) => (cur[i] ? cur : { ...cur, [i]: w / h }));
              return (
                <div key={i} className="relative h-full w-full shrink-0 snap-center overflow-hidden">
                  {m.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a five-minute private link; next/image would cache it on our server
                    <img src={m.url} alt={data.caption ?? "Subscriber photo"} draggable={false} onContextMenu={block} onLoad={(e) => measure(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} className={cn("pointer-events-none absolute inset-0 h-full w-full", fit)} />
                  ) : (
                    <video src={m.url} controls playsInline autoPlay={i === 0} preload="metadata" controlsList="nodownload noplaybackrate noremoteplayback" disablePictureInPicture disableRemotePlayback onContextMenu={block} onError={relinkOnce} onLoadedMetadata={(e) => measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)} className={cn("absolute inset-0 h-full w-full bg-black", fit)} />
                  )}
                </div>
              );
            })}
          </div>
        )}
        {data?.creatorHandle ? <RovingWatermark creatorHandle={data.creatorHandle} /> : null}

        {/*
          🔴 ONE PREMIUM BAR, EVERY ACTION BEHIND ••• (owner, 2026-11-05: "this top section in the exclusive post viewer is
          too scattered … everything in a premium button that drops down all the options … in a dotted menu"). Close on the
          left, the "Subscriber only · 1 / 3" pill, and one ••• glass button whose menu holds edit, visibility, blur, send
          and delete (report for a visitor). The same actions as before — only where they live changed.
        */}
        <div className="absolute inset-x-0 top-0 z-[3] flex items-center gap-2 bg-gradient-to-b from-black/60 to-transparent px-3 pb-6 pt-2">
          <button type="button" aria-label="Close" onClick={onClose} className="liquid-glass liquid-glass-circle liquid-glass--dark inline-flex h-11 w-11 shrink-0 items-center justify-center text-white transition active:scale-95">
            <X className="h-5 w-5" aria-hidden />
          </button>
          <span className="liquid-glass liquid-glass-pill liquid-glass--dark inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap px-3 py-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-white/90">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden /> Subscriber only
            {many ? <span className="ml-0.5 normal-case tracking-normal text-white/70">· {index + 1} / {data!.media.length}</span> : null}
          </span>
          <span className="relative ml-auto shrink-0">
            <button
              type="button"
              aria-label="More options"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="liquid-glass liquid-glass-circle liquid-glass--dark inline-flex h-11 w-11 items-center justify-center text-white transition active:scale-95"
            >
              {deleting || savingAudience ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <MoreHorizontal className="h-5 w-5" aria-hidden />}
            </button>
            {menuOpen ? (
              <>
                <button type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} className="fixed inset-0 z-[4] cursor-default" />
                <div role="menu" className="liquid-glass liquid-glass--dark absolute right-0 top-[calc(100%+0.5rem)] z-[5] w-60 overflow-hidden rounded-2xl p-1.5 text-white">
                  {isCreator && data ? (
                    <MenuRow icon={<Pencil className="h-[18px] w-[18px]" aria-hidden />} label="Edit caption" onClick={() => (setMenuOpen(false), setEditing(data.caption ?? ""))} />
                  ) : null}
                  {isCreator && data ? (
                    <MenuRow
                      icon={(audience ?? data.audience) === "hidden" ? <Eye className="h-[18px] w-[18px]" aria-hidden /> : <EyeOff className="h-[18px] w-[18px]" aria-hidden />}
                      label={(audience ?? data.audience) === "hidden" ? "Show as a locked preview" : "Hide from non-subscribers"}
                      disabled={savingAudience}
                      onClick={() => (setMenuOpen(false), void toggleAudience(audience ?? data.audience ?? "locked"))}
                    />
                  ) : null}
                  {isCreator && data && (audience ?? data.audience) !== "hidden" ? (
                    <MenuRow icon={<Aperture className="h-[18px] w-[18px]" aria-hidden />} label="Blur for visitors" onClick={() => (setMenuOpen(false), setLevelNote(null), setBlurOpen(true))} />
                  ) : null}
                  {isCreator ? (
                    <MenuRow icon={<Send className="h-[18px] w-[18px]" aria-hidden />} label="Send to chats" onClick={() => (setMenuOpen(false), setSharing(true))} />
                  ) : null}
                  {isCreator ? (
                    <MenuRow icon={<Trash2 className="h-[18px] w-[18px]" aria-hidden />} label="Delete post" danger disabled={deleting} onClick={() => (setMenuOpen(false), void del())} />
                  ) : (
                    <MenuRow icon={<Flag className="h-[18px] w-[18px]" aria-hidden />} label="Report post" onClick={() => (setMenuOpen(false), setReporting(true))} />
                  )}
                </div>
              </>
            ) : null}
          </span>
        </div>
        {reporting ? <ReportSheet targetType="sub_post" targetId={postId} open={reporting} onClose={() => setReporting(false)} /> : null}
        {sharing ? <SendSubPostSheet postId={postId} open={sharing} onClose={() => setSharing(false)} /> : null}
        {blurOpen ? (
          <div className="absolute inset-x-0 bottom-0 z-[9] rounded-t-[24px] bg-zinc-950/95 p-4 text-white ring-1 ring-white/10" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 1rem)" }} role="dialog" aria-label="How blurry visitors see this post">
            <BlurLevelPicker value={draftLevel} onChange={dragLevel} tone="dark" />
            {levelNote ? <p role="status" className="mt-2 text-[12.5px] text-white/85">{levelNote}</p> : null}
            <div className="mt-2 flex justify-end">
              <button type="button" onClick={() => setBlurOpen(false)} className="inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-full bg-white px-4 text-[13.5px] font-semibold text-zinc-950">
                {savingLevel ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Done
              </button>
            </div>
          </div>
        ) : null}
        {editing !== null ? (
          <div className="absolute inset-x-0 bottom-0 z-[9] rounded-t-[24px] bg-zinc-950/95 p-4 text-white ring-1 ring-white/10" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 1rem)" }} role="dialog" aria-label="Edit caption">
            <label htmlFor="sub-edit-caption" className="text-[13px] font-semibold">Caption</label>
            <textarea id="sub-edit-caption" rows={3} maxLength={2200} value={editing} onChange={(e) => setEditing(e.target.value)} className="mt-1.5 w-full resize-none rounded-2xl bg-white/10 px-3 py-2 text-[15px] outline-none ring-1 ring-inset ring-white/15 focus-visible:ring-2 focus-visible:ring-white/50" />
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} disabled={savingCaption} className="min-h-[2.5rem] rounded-full px-4 text-[13.5px] font-semibold text-white/80">Cancel</button>
              <button type="button" onClick={() => void saveCaption()} disabled={savingCaption} className="inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-full bg-white px-4 text-[13.5px] font-semibold text-zinc-950">
                {savingCaption ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Save
              </button>
            </div>
          </div>
        ) : null}

        {/* caption over the media's foot, out of a video's controls */}
        {data?.caption ? (
          <div className={cn("pointer-events-none absolute inset-x-0 bottom-0 z-[3] bg-gradient-to-t from-black/70 to-transparent px-4 pt-10", data.media[index]?.kind === "video" ? "pb-20" : "pb-10")}>
            {data.caption ? <p className="max-h-[30vh] overflow-y-auto whitespace-pre-line text-[14.5px] leading-relaxed text-white/95 [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">{data.caption}</p> : null}
          </div>
        ) : null}
        {data && many ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-[3] flex justify-center gap-1.5">
            {data.media.map((_, i) => (
              <span key={i} className={cn("h-1.5 rounded-full transition-all", i === index ? "w-4 bg-white" : "w-1.5 bg-white/45")} />
            ))}
          </div>
        ) : null}

        {/* likes and comments — subscribers and the creator only (0239); there is no save for a private post */}
        {data ? <PrivateInteractions postId={postId} isCreator={isCreator} giftTo={giftTo} /> : null}
        {covered ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-black">
            <EyeOff className="h-6 w-6 text-white/70" aria-hidden />
            <p className="text-[13px] text-white/70">Hidden while Frenz isn&apos;t in front</p>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

interface PrivateComment {
  id: string;
  body: string;
  createdAt: string;
  mine: boolean;
  author: { name: string; handle: string | null; avatarUrl: string | null };
  /** a sticker gift sent on this post (0304), from the gift row */
  gift?: CommentGift | null;
}

/**
 * Like and comment on a private post (owner 2026-10-12: "like and comment like a public post, but only
 * subscribers — not save"). The server checks access on every read and write; the heart answers on the
 * tap and is put back if the server refuses. One summary read when the post opens; comments load only
 * when the panel is opened.
 */
function PrivateInteractions({ postId, isCreator, giftTo }: { postId: string; isCreator: boolean; giftTo: GiftRecipient | null }) {
  const [sum, setSum] = useState<{ likes: number; liked: boolean; comments: number } | null>(null);
  const [panel, setPanel] = useState(false);
  const [comments, setComments] = useState<PrivateComment[] | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [reportComment, setReportComment] = useState<string | null>(null);
  const commentsRequested = useRef(false);

  useEffect(() => {
    let alive = true;
    void fetch(`/api/sub/posts/${postId}/like`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { likes?: number; liked?: boolean; comments?: number } | null) => alive && j && setSum({ likes: j.likes ?? 0, liked: !!j.liked, comments: j.comments ?? 0 }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [postId]);

  const toggleLike = () => {
    if (!sum) return;
    haptic("selection");
    const prev = sum;
    const next = { ...sum, liked: !sum.liked, likes: sum.likes + (sum.liked ? -1 : 1) };
    setSum(next);
    void fetch(`/api/sub/posts/${postId}/like`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ like: next.liked }) })
      .then((r) => !r.ok && setSum(prev))
      .catch(() => setSum(prev));
  };

  const loadComments = useCallback(() => {
    if (commentsRequested.current) return;
    commentsRequested.current = true;
    void fetch(`/api/sub/posts/${postId}/comments`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { comments?: PrivateComment[]; error?: string }) => {
        setComments(j.comments ?? []);
        if (j.error) setNote(j.error);
      })
      .catch(() => {
        commentsRequested.current = false;
        setComments([]);
      });
  }, [postId]);

  // a post with comments has them read in the background as it opens, so the tray opens already filled
  useEffect(() => {
    if (sum && sum.comments > 0) loadComments();
  }, [sum, loadComments]);

  const openPanel = () => {
    haptic("selection");
    setPanel(true);
    loadComments();
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setNote(null);
    const res = await fetch(`/api/sub/posts/${postId}/comments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: text }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { id?: string; error?: string } | null;
    setSending(false);
    if (!res?.ok || !j?.id) return setNote(j?.error ?? "Couldn't post that.");
    setDraft("");
    setComments((c) => [...(c ?? []), { id: j.id!, body: text, createdAt: new Date().toISOString(), mine: true, author: { name: "You", handle: null, avatarUrl: null } }]);
    setSum((s0) => (s0 ? { ...s0, comments: s0.comments + 1 } : s0));
  };

  const remove = (c: PrivateComment) => {
    const prev = comments;
    setComments((list) => (list ?? []).filter((x) => x.id !== c.id));
    setSum((s0) => (s0 ? { ...s0, comments: Math.max(0, s0.comments - 1) } : s0));
    void fetch(`/api/sub/posts/${postId}/comments`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commentId: c.id }) })
      .then((r) => !r.ok && setComments(prev))
      .catch(() => setComments(prev));
  };

  if (!sum) return null;
  return (
    <>
      {reportComment ? <ReportSheet targetType="sub_comment" targetId={reportComment} open onClose={() => setReportComment(null)} /> : null}
      {/* the engagement rail — frosted discs with a hairline ring, the reels rail's look */}
      <div className="absolute bottom-28 right-3 z-[4] flex flex-col items-center gap-4">
        <button type="button" onClick={toggleLike} aria-pressed={sum.liked} aria-label={sum.liked ? "Unlike" : "Like"} className="group flex flex-col items-center gap-1 text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]">
          <span className={cn("flex h-12 w-12 items-center justify-center rounded-full bg-black/40 ring-1 ring-inset ring-white/15 transition group-active:scale-90 motion-reduce:transition-none", sum.liked && "bg-rose-500/20 ring-rose-400/40")}>
            <Heart className={cn("h-6 w-6 transition-transform motion-reduce:transition-none", sum.liked && "scale-110 fill-rose-500 text-rose-500")} aria-hidden />
          </span>
          <span className="text-[12px] font-semibold tabular-nums">{formatCompactNumber(sum.likes)}</span>
        </button>
        <button type="button" onClick={openPanel} aria-label="Comments" className="group flex flex-col items-center gap-1 text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/40 ring-1 ring-inset ring-white/15 transition group-active:scale-90 motion-reduce:transition-none">
            <MessageCircle className="h-6 w-6" aria-hidden />
          </span>
          <span className="text-[12px] font-semibold tabular-nums">{formatCompactNumber(sum.comments)}</span>
        </button>
      </div>
      {panel ? (
        <>
          {/* a tap above the tray closes it, like the reels and feed sheets */}
          <button type="button" aria-label="Close comments" tabIndex={-1} onClick={() => setPanel(false)} className="absolute inset-0 z-[5] cursor-default bg-black/40" />
          {/* 2026-10-14 (owner): the same height as the reels and feed comment sheets, not a small strip */}
          <section aria-label="Comments" className="absolute inset-x-0 bottom-0 z-[6] flex h-[68%] flex-col overflow-hidden rounded-t-[28px] bg-zinc-950/[0.97] text-white shadow-[0_-24px_60px_-20px_rgba(0,0,0,0.9)] ring-1 ring-inset ring-white/[0.08]">
            {/* a hairline of gold across the top edge — the private, members-only mark */}
            <span aria-hidden className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />
            <span aria-hidden className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-white/25" />
            <header className="flex items-center justify-between gap-3 px-5 pb-3 pt-2.5">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-[16px] font-bold tracking-tight">
                  Comments
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11.5px] font-semibold tabular-nums text-white/80">{formatCompactNumber(sum.comments)}</span>
                </p>
                <p className="mt-0.5 flex items-center gap-1 text-[11.5px] font-medium text-amber-200/80">
                  <Lock className="h-3 w-3" aria-hidden />
                  Only subscribers can see these
                </p>
              </div>
              <button type="button" aria-label="Close comments" onClick={() => setPanel(false)} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] transition active:scale-90 motion-reduce:active:scale-100">
                <X className="h-5 w-5" aria-hidden />
              </button>
            </header>
            <div className="h-px shrink-0 bg-white/[0.07]" />
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
              {comments === null ? (
                <ul className="space-y-5" aria-busy="true" aria-label="Loading comments">
                  {[0, 1, 2].map((k) => (
                    <li key={k} className="flex items-start gap-3">
                      <span className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-white/10 motion-reduce:animate-none" />
                      <span className="flex-1 space-y-2 pt-1">
                        <span className="block h-3 w-24 animate-pulse rounded-full bg-white/10 motion-reduce:animate-none" />
                        <span className="block h-3 w-3/4 animate-pulse rounded-full bg-white/[0.07] motion-reduce:animate-none" />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : comments.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 py-8 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400/20 to-violet-400/20 ring-1 ring-inset ring-white/10">
                    <MessageCircle className="h-6 w-6 text-amber-200" aria-hidden />
                  </span>
                  <div>
                    <p className="text-[15px] font-semibold">No comments yet</p>
                    <p className="mt-1 text-[13px] text-white/55">Be the first to say something.</p>
                  </div>
                </div>
              ) : (
                <ul className="space-y-5">
                  {comments.map((c) => (
                    <li key={c.id} className="flex items-start gap-3">
                      <span className="shrink-0 rounded-full bg-gradient-to-br from-sky-400 via-indigo-500 to-violet-500 p-[1.5px]">
                        {c.author.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={c.author.avatarUrl} alt="" className="h-10 w-10 rounded-full border-2 border-zinc-950 object-cover" />
                        ) : (
                          <span className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-zinc-950 bg-zinc-800 text-[14px] font-bold">{c.author.name.charAt(0).toUpperCase()}</span>
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-baseline gap-2 text-[13px]">
                          <span className="truncate font-semibold">{c.author.name}</span>
                          <span className="shrink-0 text-[11.5px] text-white/45">{shortAgo(c.createdAt)}</span>
                        </p>
                        {c.gift ? <CommentGiftCard gift={c.gift} /> : null}
                        {/* a gift with no note carries the server's "Sent a sticker gift: …" body (the table needs one) — the sticker says it already */}
                        {c.gift && c.body.startsWith("Sent a sticker gift:") ? null : <p className="mt-0.5 whitespace-pre-line break-words text-[14.5px] leading-snug text-white/90">{c.body}</p>}
                      </div>
                      {c.mine || isCreator ? (
                        <button type="button" aria-label="Delete comment" onClick={() => remove(c)} className="-mr-2 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/45 transition active:bg-white/10 active:text-rose-400">
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      ) : null}
                      {!c.mine ? (
                        <button type="button" aria-label="Report comment" onClick={() => setReportComment(c.id)} className="-mr-2 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/45 transition active:bg-white/10 active:text-white">
                          <Flag className="h-4 w-4" aria-hidden />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {note ? <p role="alert" className="px-5 pb-1 text-[12.5px] font-medium text-rose-400">{note}</p> : null}
            <div className="shrink-0 border-t border-white/[0.07] bg-zinc-950 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
              {/* one-tap reactions — the quickest way to answer a post */}
              <div className="mb-3 flex justify-between px-1">
                {QUICK_REACTIONS.map((e) => (
                  <button key={e} type="button" aria-label={`Add ${e}`} onClick={() => setDraft((d) => (d + e).slice(0, 1000))} className="flex h-10 w-10 items-center justify-center rounded-full text-[22px] transition active:scale-90 active:bg-white/10 motion-reduce:active:scale-100">
                    {e}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 rounded-full bg-white/[0.08] p-1.5 pl-4 ring-1 ring-inset ring-white/10 focus-within:ring-white/25">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value.slice(0, 1000))}
                  onKeyDown={(e) => e.key === "Enter" && void send()}
                  placeholder="Add a comment…"
                  aria-label="Add a comment"
                  enterKeyHint="send"
                  className="min-h-10 min-w-0 flex-1 bg-transparent text-[15px] text-white outline-none placeholder:text-white/45"
                />
                {/* owner, 2026-10-28: "add the sticker gifting in … exclusive posts' comments" — to the creator, warmed while open */}
                {giftTo && !isCreator ? (
                  <PostGiftButton author={giftTo} subPostId={postId} onSent={() => { commentsRequested.current = false; loadComments(); setSum((s) => (s ? { ...s, comments: s.comments + 1 } : s)); }} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/85 transition active:scale-90 active:bg-white/10 motion-reduce:active:scale-100" />
                ) : null}
                <button type="button" onClick={() => void send()} disabled={!draft.trim() || sending} aria-label="Post comment" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-[0_6px_18px_-6px_rgba(124,58,237,0.8)] transition active:scale-90 disabled:from-white/15 disabled:to-white/15 disabled:shadow-none motion-reduce:active:scale-100">
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
                </button>
              </div>
            </div>
          </section>
        </>
      ) : null}
    </>
  );
}

const QUICK_REACTIONS = ["❤️", "🔥", "😍", "👏", "😂", "🙌", "💯"] as const;

/** "now", "5m", "3h", "2d", "4w" — the compact stamp comment lists use. */
function shortAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s) || s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 604_800) return `${Math.floor(s / 86_400)}d`;
  return `${Math.floor(s / 604_800)}w`;
}

/**
 * The viewer's mark on a private post — ONE badge that hops corners, not a
 * pattern scattered across the media (owner, 2026-10-14: "remove the private
 * post watermark that is scattered on the screen, and use the watermarks that
 * appears at the top and bottom switching every 3 seconds"). Same corners and
 * timing as a downloaded video's watermark (lib/media/watermark-mark-geometry.ts).
 * Clear of the top bar, and above a video's controls.
 *
 * It is the ONLY mark (owner, 2026-10-14: "the one moving alone is enough, and
 * add /the user's name that opens the profile page in the moving watermark"):
 * the creator's fixed bottom-edge address is gone and its link rides here,
 * a tap opening the creator's PUBLIC profile, never this private post.
 *
 * Owner, 2026-10-17: "In all watermarks, no Frenz and Frenzsave, only domain and username" —
 * the mark is exactly "frenzsave.com/<creator>". The viewer's @handle is no longer drawn.
 */
function RovingWatermark({ creatorHandle }: { creatorHandle: string }) {
  const [k, setK] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setK((v) => (v + 1) % WATERMARK_CORNERS.length), WATERMARK_CORNER_SECONDS * 1000);
    return () => window.clearInterval(id);
  }, []);
  const corner = WATERMARK_CORNERS[k]!;
  const text = `frenzsave.com${profilePath(creatorHandle)}`;
  const cls = cn(
    "absolute z-[2] select-none whitespace-nowrap rounded-full bg-black/30 px-2.5 py-1 text-[12px] font-semibold text-white/75 [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]",
    corner.startsWith("top") ? "top-16" : "bottom-28",
    /*
      Right-hand corners stand LEFT of the like / comment rail (owner, 2026-11-01: the mark "is hiding under the comment"
      when it moves to the engagement tray). The rail is `right-3` + 48 px discs from bottom-28 up, under z-[4]; at
      right-3 the mark sat in that same box. 4.5rem = the rail's 3.75rem + a 0.75rem gap.
    */
    corner.endsWith("left") ? "left-3" : "right-[4.5rem]",
  );
  return (
    <a href={profilePath(creatorHandle)} aria-label={`Open @${creatorHandle}'s profile`} className={cls}>
      {text}
    </a>
  );
}

/** The visitor's locked grid (Exclusive.dc.html). No private file reaches it — only the blurred preview. */
function LockedGrid({ posts, more }: { posts: Card[]; more: boolean }) {
  const kind = (p: Card) => (p.items > 1 ? `${p.items} items` : p.hasVideo ? "Video" : "Photo");
  // Creator analytics (0297): the funnel's first two steps — the locked previews SEEN (once the grid is on screen) and
  // Subscribe TAPPED on one. Counted for signed-in visitors, once per post and day, by the server; a beacon, never awaited.
  const sectionRef = useRef<HTMLElement>(null);
  const report = useCallback((kind: "preview_seen" | "subscribe_tapped", postIds: string[]) => {
    if (!postIds.length) return;
    void fetch("/api/sub/preview-events", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", keepalive: true, body: JSON.stringify({ kind, postIds: postIds.slice(0, 30) }) }).catch(() => {});
  }, []);
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined" || !posts.length) return;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      report("preview_seen", posts.map((p) => p.id));
    }, { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, [posts, report]);
  return (
    <section ref={sectionRef} aria-labelledby="locked-posts" className="frenz-ui text-frenz-ink">
      <h2 id="locked-posts" className="m-0 flex items-baseline gap-2 px-1 pb-2.5 font-heading text-[19px] font-bold tracking-[-0.4px]">
        Exclusive posts
        <span className="font-body text-sm font-semibold text-frenz-muted">
          {posts.length}
          {more ? "+" : ""}
        </span>
      </h2>
      <ul className="grid grid-cols-2 gap-2">
        {posts.map((p) => (
          <li key={p.id}>
            <a
              href="#sub-offer"
              onClick={() => report("subscribe_tapped", [p.id])}
              aria-label={`Locked ${kind(p).toLowerCase()}${p.mature ? ", Mature (18+)" : ""} — subscribe to view`}
              // rounded for real on an iPhone too (the playing, blurred clip used to show square corners — owner, 2026-10-30)
              className={cn("relative block h-[220px] rounded-[20px] bg-[#1A1430]", ROUNDED_CLIP, BLUR_FRAME_CLASS)}
            >
              {p.blurVideoUrl ? (
                <BlurredClip src={p.blurVideoUrl} poster={p.blurUrl ?? p.coverUrl} level={p.blurLevel} className={BLUR_COVER} />
              ) : p.blurUrl || p.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- the server's blurred preview first; an old cover, blurred, only without one
                <img src={p.blurUrl ?? p.coverUrl ?? undefined} alt="" aria-hidden draggable={false} className={cn("pointer-events-none", BLUR_COVER, blurClass(p.blurLevel))} />
              ) : null}
              <span aria-hidden className="absolute inset-0 bg-black/25" />
              <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white">
                <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-black/30">
                  <Lock className="h-5 w-5" />
                </span>
                <span className="rounded-full bg-black/35 px-2.5 py-0.5 text-xs font-bold">
                  {kind(p)}
                  {p.mature ? " · 18+" : ""}
                </span>
              </span>
            </a>
          </li>
        ))}
        <li>
          <a href="#sub-offer" className="frenz-nav-glass frenz-nav-glass--static flex h-[220px] flex-col items-center justify-center gap-1 rounded-[20px] px-4 text-center">
            <span className="font-heading text-[17px] font-bold text-frenz-ink">See everything</span>
            <span className="text-[13px] text-frenz-muted">Subscribe to unlock all posts</span>
          </a>
        </li>
      </ul>
    </section>
  );
}

/** One row of the viewer's ••• menu — a 48 px target, icon then label; red for a destructive action. */
function MenuRow({ icon, label, onClick, danger, disabled }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[14.5px] font-semibold transition active:bg-white/10 disabled:opacity-50",
        danger ? "text-rose-300" : "text-white",
      )}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10">{icon}</span>
      {label}
    </button>
  );
}
