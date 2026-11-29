"use client";

import { ArrowLeft, ArrowRight, AudioLines, Clapperboard, History, ImagePlus, Mic, Pause, Play, type LucideIcon, Compass } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { SHOWCASE_VIDEO, slideHref, type ShowcaseSlide, type ShowcaseTarget } from "@/lib/ai/showcase/slides";
import { cn } from "@/lib/utils";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE SHOWCASE CAROUSEL — the welcome page's "what Frenz AI makes"
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Brief A "SHOWCASE / CAROUSEL", point by point:
 *
 *   · advances every 3 s ........................... ADVANCE_MS, one setTimeout
 *   · swipe / scroll by hand ....................... native CSS scroll-snap
 *   · touch, wheel, key, focus or hover pauses it .. `hold()` / `focused`
 *   · resumes after 6 s idle ....................... RESUME_MS
 *   · stops on a hidden tab ........................ visibilitychange
 *   · reduced motion: no autoplay, no smooth scroll  matchMedia
 *   · no package, no polling ....................... ~this file
 *   · first image priority, the rest lazy .......... `eager` + fetchpriority
 *
 * Two things beyond the list, both to keep it cheap and usable:
 *
 *   · it also stops when the carousel is OFF SCREEN (IntersectionObserver), so
 *     a member reading the bottom of the page is not paying for a timer and a
 *     smooth scroll every 3 s they cannot see;
 *   · it has a pause button. Content that moves on its own for more than five
 *     seconds needs one (WCAG 2.2.2), and pausing on focus alone does not help
 *     somebody who is reading.
 *
 * The slides are props, baked into the HTML by the server
 * (lib/ai/showcase/server.ts). This component never fetches anything.
 */

const ADVANCE_MS = 3000;
const RESUME_MS = 6000;

const TARGET_ICON: Record<ShowcaseTarget, LucideIcon> = {
  explore: Compass,
  "text-to-video": Clapperboard,
  "image-to-video": ImagePlus,
  "lip-sync": Clapperboard,
  "text-to-audio": AudioLines,
  "voice-cloning": Mic,
  history: History,
};

export function AiShowcase({
  slides,
  base,
  desktopOnly,
  variant = "card",
  overlay,
  className,
}: {
  slides: ShowcaseSlide[];
  /**
   * "hero" (step 16, design/AIStudio.dc.html, 2026-10-19): the welcome page's full-bleed featured carousel
   * — one slide at a time edge to edge, the words and "Try it" over the foot, glass page dots. Same
   * autoplay, clip and pause rules as the card carousel; only the layout differs.
   */
  variant?: "card" | "hero";
  /** Hero only: what sits over the top of every slide (the Frenz AI and credits pills). */
  overlay?: ReactNode;
  /** The door's base path — "/ai" or "/studio/ai". */
  base: string;
  /**
   * Owner, 2026-10-05: "this showcase card section should only be in the
   * welcome and homepage (explore) … and no other AI page on mobile; the
   * showcase cards can show on large screen on all AI pages." Tool pages pass
   * this: hidden below `lg`, and while hidden it costs nothing — the first
   * image is lazy instead of high-priority (an eager <img> inside
   * display:none still downloads), and autoplay never starts because the
   * off-screen observer never reports it visible.
   */
  desktopOnly?: boolean;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const resumeRef = useRef<number | undefined>(undefined);
  const [active, setActive] = useState(0);
  const [held, setHeld] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [paused, setPaused] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  const [reduced, setReduced] = useState(false);
  /*
    A slide with a clip stays up for the clip (3–8 s), not a flat 3 s, and the
    clip plays ONLY while it is the active slide, on screen, in a visible tab,
    not paused by the member, without reduced motion and without Data Saver —
    so nobody downloads a video they cannot see (owner, 2026-10-06).
  */
  const [dwell, setDwell] = useState(ADVANCE_MS);
  const [saveData, setSaveData] = useState(false);
  useEffect(() => {
    const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    setSaveData(!!c?.saveData);
  }, []);
  useEffect(() => setDwell(ADVANCE_MS), [active]);
  const motionOk = onScreen && tabVisible && !paused && !reduced && !saveData;
  const count = slides.length;

  /* Interaction holds autoplay, and every new interaction restarts the 6 s. */
  const hold = useCallback(() => {
    setHeld(true);
    window.clearTimeout(resumeRef.current);
    resumeRef.current = window.setTimeout(() => setHeld(false), RESUME_MS);
  }, []);

  useEffect(() => () => window.clearTimeout(resumeRef.current), []);

  /* Environment: reduced motion, tab visibility, on-screen. All event-driven. */
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMq = () => setReduced(mq.matches);
    onMq();
    mq.addEventListener("change", onMq);
    const onVis = () => setTabVisible(document.visibilityState === "visible");
    onVis();
    document.addEventListener("visibilitychange", onVis);
    let io: IntersectionObserver | undefined;
    if (rootRef.current && "IntersectionObserver" in window) {
      io = new IntersectionObserver(([e]) => setOnScreen(!!e?.isIntersecting), { threshold: 0.35 });
      io.observe(rootRef.current);
    } else {
      setOnScreen(true);
    }
    return () => {
      mq.removeEventListener("change", onMq);
      document.removeEventListener("visibilitychange", onVis);
      io?.disconnect();
    };
  }, []);

  /* Which slide is showing — read from the snap, so a swipe updates the dots. */
  useEffect(() => {
    const track = trackRef.current;
    if (!track || count < 2 || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            const i = Number((e.target as HTMLElement).dataset.index);
            if (Number.isFinite(i)) setActive(i);
          }
        }
      },
      { root: track, threshold: 0.6 },
    );
    for (const el of Array.from(track.children)) io.observe(el);
    return () => io.disconnect();
  }, [count]);

  const go = useCallback(
    (i: number) => {
      const track = trackRef.current;
      const el = track?.children[i] as HTMLElement | undefined;
      if (!track || !el) return;
      // `scrollTo` on the TRACK only — `scrollIntoView` would also scroll the page.
      // Centre the slide (the track snaps to centre so both neighbours peek).
      track.scrollTo({ left: el.offsetLeft - (track.clientWidth - el.offsetWidth) / 2, behavior: reduced ? "auto" : "smooth" });
      setActive(i);
    },
    [reduced],
  );

  const autoplay = count > 1 && !held && !focused && !hovered && !paused && onScreen && tabVisible && !reduced;

  useEffect(() => {
    if (!autoplay) return;
    const t = window.setTimeout(() => go((active + 1) % count), dwell);
    return () => window.clearTimeout(t);
  }, [autoplay, active, count, go, dwell]);

  if (count === 0) return null;

  const step = (delta: number) => {
    hold();
    go((active + delta + count) % count);
  };

  if (variant === "hero") {
    return (
      <section
        ref={rootRef}
        aria-roledescription="carousel"
        aria-label="What Frenz AI makes"
        className={cn("ai-showcase-art relative h-[500px] overflow-hidden", className)}
        onFocus={() => setFocused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setFocused(false);
            hold();
          }
        }}
      >
        <div
          ref={trackRef}
          className="flex h-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          aria-live={autoplay ? "off" : "polite"}
          onPointerDown={hold}
          onWheel={hold}
          onTouchStart={hold}
          onKeyDown={hold}
        >
          {slides.map((s, i) => (
            <HeroSlide
              key={s.id}
              slide={s}
              index={i}
              count={count}
              href={slideHref(base, s.target)}
              first={i === 0}
              playing={motionOk && i === active}
              onDuration={i === active ? (sec) => setDwell(Math.min(SHOWCASE_VIDEO.maxDwellMs, Math.max(ADVANCE_MS, Math.round(sec * 1000)))) : undefined}
            />
          ))}
        </div>
        {overlay ? <div className="pointer-events-none absolute inset-x-4 top-3.5 flex items-center justify-between gap-2 [&>*]:pointer-events-auto">{overlay}</div> : null}
        {count > 1 ? (
          // the design's glass page dots — glass because they sit over the video
          <div className="pointer-events-none absolute inset-x-0 bottom-[34px] flex justify-center">
            <div className="pointer-events-auto flex h-[30px] items-center rounded-full ai-glass ai-glass--media px-1.5">
              {slides.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    hold();
                    go(i);
                  }}
                  aria-label={`Show slide ${i + 1} of ${count}`}
                  aria-current={i === active ? "true" : undefined}
                  className="flex h-[30px] items-center justify-center px-[3px]"
                >
                  <span className={cn("block h-1.5 rounded-full transition-[width,background-color]", i === active ? "w-[18px] bg-white" : "w-1.5 bg-white/50")} />
                </button>
              ))}
              {!reduced ? (
                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  aria-label={paused ? "Play the showcase" : "Pause the showcase"}
                  aria-pressed={paused}
                  className="ml-0.5 flex h-[30px] w-6 items-center justify-center text-white/80"
                >
                  {paused ? <Play className="h-3 w-3" aria-hidden /> : <Pause className="h-3 w-3" aria-hidden />}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <section
      ref={rootRef}
      aria-roledescription="carousel"
      aria-label="What Frenz AI makes"
      className={cn("ai-showcase relative", desktopOnly && "hidden lg:block", className)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
          hold();
        }
      }}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") {
          setHovered(false);
          hold();
        }
      }}
    >
      {/*
        Reference (owner, 2026-10-05, "Turn Words Into Motion"): the active card
        centred, its neighbours peeking at both edges, and the controls INSIDE
        the card — glass arrows in the bottom corners, bar dots between them.
        The track bleeds to the page edge (`--ai-bleed`) so the peeks reach the
        screen edge as in the reference.
      */}
      <div
        ref={trackRef}
        className="ai-showcase-track"
        aria-live={autoplay ? "off" : "polite"}
        onPointerDown={hold}
        onWheel={hold}
        onTouchStart={hold}
        onKeyDown={hold}
      >
        {slides.map((s, i) => (
          <SlideCard
            key={s.id}
            slide={s}
            index={i}
            count={count}
            href={slideHref(base, s.target)}
            eager={!desktopOnly}
            playing={motionOk && i === active}
            onDuration={i === active ? (sec) => setDwell(Math.min(SHOWCASE_VIDEO.maxDwellMs, Math.max(ADVANCE_MS, Math.round(sec * 1000)))) : undefined}
          />
        ))}
      </div>

      {count > 1 ? (
        // Over the active card's foot. `pointer-events-none` on the row so a
        // swipe that starts between the buttons still reaches the track.
        <div className="ai-showcase-controls pointer-events-none absolute bottom-0 flex items-center justify-between px-2 pb-2 sm:px-2.5 sm:pb-2.5">
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label="Previous slide"
            className="ai-showcase-hit pointer-events-auto"
          >
            <span className="ai-showcase-btn">
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            </span>
          </button>
          <div className="pointer-events-auto flex items-center">
            {slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  hold();
                  go(i);
                }}
                aria-label={`Show slide ${i + 1} of ${count}`}
                aria-current={i === active ? "true" : undefined}
                className="flex h-8 w-5 items-center justify-center"
              >
                <span
                  className={cn(
                    "block h-[3px] rounded-full transition-colors",
                    i === active ? "w-4 bg-white" : "w-3 bg-white/45",
                  )}
                />
              </button>
            ))}
            {!reduced ? (
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? "Play the showcase" : "Pause the showcase"}
                aria-pressed={paused}
                className="ml-1 flex h-8 w-6 items-center justify-center text-white/75 hover:text-white"
              >
                {paused ? <Play className="h-3 w-3" aria-hidden /> : <Pause className="h-3 w-3" aria-hidden />}
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label="Next slide"
            className="ai-showcase-hit pointer-events-auto"
          >
            <span className="ai-showcase-btn">
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            </span>
          </button>
        </div>
      ) : null}
    </section>
  );
}

/** One full-bleed hero slide: the picture (and its clip while active), the scrims, and the words with "Try it". */
function HeroSlide({
  slide,
  index,
  count,
  href,
  first,
  playing,
  onDuration,
}: {
  slide: ShowcaseSlide;
  index: number;
  count: number;
  href: string;
  first: boolean;
  playing: boolean;
  onDuration?: (seconds: number) => void;
}) {
  const Icon = TARGET_ICON[slide.target];
  return (
    <div role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${count}`} data-index={index} className="relative h-full w-full shrink-0 snap-center overflow-hidden">
      {slide.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- already-sized webp on the CDN (see SlideCard)
        <img
          src={slide.image.sm}
          srcSet={`${slide.image.sm} 720w, ${slide.image.lg} 1280w`}
          sizes="100vw"
          width={slide.image.width}
          height={slide.image.height}
          alt={slide.alt}
          loading={first ? "eager" : "lazy"}
          fetchPriority={first ? "high" : "low"}
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <Icon className="absolute -right-6 top-1/3 h-52 w-52 -translate-y-1/2 text-white/[0.08]" strokeWidth={1} aria-hidden />
      )}
      {slide.video && playing ? (
        <video
          src={slide.video.url}
          poster={slide.image?.sm}
          muted
          playsInline
          autoPlay
          loop
          preload="auto"
          aria-hidden
          onLoadedMetadata={(e) => onDuration?.(e.currentTarget.duration)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}
      {/* the design's scrims, so the pills and the words read on any picture */}
      <span aria-hidden className="absolute inset-x-0 top-0 h-[140px] bg-gradient-to-b from-black/45 to-transparent" />
      <span aria-hidden className="absolute inset-x-0 bottom-0 h-[300px] bg-gradient-to-t from-black/85 to-transparent" />
      <div className="absolute inset-x-5 bottom-[78px] flex flex-col gap-2.5">
        {slide.chip ? (
          <span className="flex items-center gap-1.5 self-start rounded-full ai-glass ai-glass--media py-1.5 pl-2 pr-3 text-[13px] font-semibold text-white">
            <Icon className="h-3.5 w-3.5" aria-hidden />
            {slide.chip}
          </span>
        ) : null}
        <h2 className="m-0 line-clamp-2 font-heading text-[34px] font-extrabold leading-[1.05] tracking-[-1.2px] text-white">
          {slide.title}
          {slide.highlight ? ` ${slide.highlight}` : ""}
        </h2>
        {slide.description ? <p className="m-0 line-clamp-2 text-[15px] leading-snug text-white/90">{slide.description}</p> : null}
        <Link
          href={href}
          prefetch={false}
          data-ai-members=""
          // a white pill in BOTH themes, so its words are fixed dark ink — the theme's ink turns white in dark mode and the
          // label vanished (owner, 2026-11-29, a dark-mode screenshot)
          className="mt-1 inline-flex h-11 items-center gap-1.5 self-start rounded-full bg-white px-[18px] text-[15px] font-bold text-[#12111A] no-underline transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black"
        >
          Try it <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
    </div>
  );
}

/**
 * One slide. Also the admin editor's LIVE PREVIEW (features/admin/ai-showcase-editor.tsx)
 * — the same component, so what the admin sees is exactly what ships.
 */
export function SlideCard({
  slide,
  index,
  count,
  href,
  preview,
  eager = true,
  playing = false,
  onDuration,
}: {
  slide: ShowcaseSlide;
  index: number;
  count: number;
  href: string;
  /** false when the carousel may be hidden (desktop-only): then no slide image is fetched eagerly. */
  eager?: boolean;
  /** Play the slide's clip now — the carousel decides (active, visible, allowed). */
  playing?: boolean;
  /** The clip's length in seconds, once known — the carousel's dwell. */
  onDuration?: (seconds: number) => void;
  /** Admin preview: no navigation, no gating. */
  preview?: boolean;
}) {
  const Icon = TARGET_ICON[slide.target];
  const first = index === 0 && eager;
  const body = (
    <>
      {slide.image ? (
        // A plain <img> on purpose: the two copies are already sized webp on a
        // CDN, so the Vercel image optimizer would only bill a second encode.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={slide.image.sm}
          srcSet={`${slide.image.sm} 720w, ${slide.image.lg} 1280w`}
          sizes="(min-width: 768px) 720px, 100vw"
          width={slide.image.width}
          height={slide.image.height}
          alt={slide.alt}
          loading={first ? "eager" : "lazy"}
          fetchPriority={first ? "high" : "low"}
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <Icon className="absolute -right-4 top-1/2 h-40 w-40 -translate-y-1/2 text-white/[0.08] sm:h-52 sm:w-52" strokeWidth={1} aria-hidden />
      )}
      {/*
        The clip exists in the DOM only while it plays: no <video> element, no
        preload, no bytes for a slide nobody is looking at. The image (its
        poster) stays underneath, so the swap never flashes empty.
      */}
      {slide.video && playing ? (
        <video
          src={slide.video.url}
          poster={slide.image?.sm}
          muted
          playsInline
          autoPlay
          loop
          preload="auto"
          aria-hidden
          onLoadedMetadata={(e) => onDuration?.(e.currentTarget.duration)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}
      {/*
        The scrim, as in the reference: deep brand navy from the LEFT, where the
        words are, clearing to the right so the picture's subject stays bright —
        plus a short foot for the controls. Text must stay readable on ANY
        uploaded image.
      */}
      <span className="absolute inset-0 bg-gradient-to-r from-[#0b1340]/80 via-[#0b1340]/35 to-transparent" aria-hidden />
      <span className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#0b1340]/55 to-transparent" aria-hidden />

      <span className="absolute inset-x-0 top-0 block p-4 sm:p-5">
        {slide.chip ? (
          <span className="inline-flex items-center gap-2 rounded-full bg-white/[0.14] py-1 pl-1 pr-3 text-[12px] font-medium text-white ring-1 ring-inset ring-white/30">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-violet-400 to-indigo-500">
              <Icon className="h-3 w-3" aria-hidden />
            </span>
            {slide.chip}
          </span>
        ) : null}

        {/*
          The reference's headline is a SERIF ITALIC, white, on two lines —
          title, then the highlighted words. `.font-showcase` is the device's own
          serif (zero bytes; app/globals.css), used for this headline only.
        */}
        <span className="font-showcase mt-3 block text-[1.75rem] leading-[1.05] text-white sm:mt-4 sm:text-[2.35rem]">
          <span className="line-clamp-1">{slide.title}</span>
          {slide.highlight ? <span className="line-clamp-1">{slide.highlight}</span> : null}
        </span>
        {slide.description ? (
          <span className="mt-2 line-clamp-2 max-w-[34ch] text-[13px] leading-snug text-white/90 sm:max-w-[40ch] sm:text-[14.5px]">
            {slide.description}
          </span>
        ) : null}
      </span>
    </>
  );

  const frame = cn(
    // min-h: inside a tool page the card is narrower, and 16:10 alone left the text no room above the controls (measured 2026-10-05)
    "ai-showcase-art relative block aspect-[5/4] min-h-[13.75rem] overflow-hidden rounded-[1.375rem] min-[380px]:aspect-[16/10] sm:aspect-[2/1]",
    "shadow-[0_12px_32px_-20px_rgba(20,30,90,0.55)] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
  );

  return (
    <div role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${count}`} data-index={index}>
      {preview ? (
        <div className={frame}>{body}</div>
      ) : (
        /*
          🔴 prefetch={false} — measured 2026-10-05. With the default, every
          slide the AUTOPLAY scrolled into view prefetched its tool's RSC
          payload (`/ai/image-to-video?_rsc=…`, `/ai/lip-sync?_rsc=…`): one to
          three server renders per idle visit, plus the JS chunks they pull in,
          that nobody asked for — and for a guest
          a render of a page that refuses them. Median idle requests (3 runs,
          member, 8 s window): 0 on the old page, 9 on this one with prefetch on.
          A tap still navigates normally.
        */
        <Link href={href} prefetch={false} className={frame} data-ai-members="">
          {body}
        </Link>
      )}
    </div>
  );
}

