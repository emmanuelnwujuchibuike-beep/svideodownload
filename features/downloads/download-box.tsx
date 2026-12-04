"use client";

import { ClipboardPaste, Loader2, Search, X } from "lucide-react";
import dynamic from "next/dynamic";
import { type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { MORE_PLATFORMS, SUPPORTED_PLATFORMS, SupportedPlatforms } from "@/components/landing/supported-platforms";
import { DownloadIcon, LinkIcon } from "@/features/frenz-ui/icons";
import { PreparingAd } from "@/features/monetization/preparing-ad";
import { MultiLinkButton } from "@/features/downloader/multi-link/multi-link-button";
import { DEFAULT_MULTI_LINK_PUBLIC, type MultiLinkPublicConfig } from "@/lib/downloads/multi-link-config";
import type { PlatformStatusMap } from "@/lib/platform-status";
import { useUser } from "@/features/auth/use-user";
import { useEntitlements } from "@/features/auth/use-entitlements";
import { useGatewayMemory } from "@/features/download-hub/use-gateway-memory";
import { useDownloader } from "@/features/downloader/use-downloader";
import { useScrollToResult } from "@/features/downloader/use-result-scroll";
import { guestSignInRequired, onDownloadPreparing, startDownload } from "@/features/downloads/manager";
import { useHasDownloadActivity, warmFloatingProgress } from "@/features/downloads/use-download-activity";
import { useHistory } from "@/features/history/use-history";
import { limitForPlan, totalUsedBytes } from "@/features/history/usage";
import { getAutoDownload, getPreferredQuality } from "@/lib/download-hub/auto-download";
import { pickFormat } from "@/lib/download-hub/context";
/* `BRAND_ICONS`, `FLAGSHIP_IDS` and `PLATFORMS` are gone with the hand-rolled
   strip above — the shared `SupportedPlatforms` owns the marks now. Only
   `detectPlatform` is still needed, for the live "Detected …" line. */
import { detectPlatform, platformLinkPhrase } from "@/lib/platforms";
import { cn, formatCompactNumber } from "@/lib/utils";
import { checkSourceUrl } from "@/lib/source-url";
import type { MediaKind, PlatformId } from "@/types";
import { PASTE_LINK_PLACEHOLDER } from "@/lib/downloads/paste-placeholder";
import { failureCopyFor } from "@/lib/downloads/failure-copy";

/*
  🔴 CODE-SPLIT, ALL OF IT (owner, 2026-08-16: "make the download page…
  reusable" → landing now renders this exact component, which put the
  landing page's cold-entry bundle at 322 kB against a 275 kB ceiling, and
  even pushed /downloads itself to its own 300 kB ceiling — this component
  was never held to either budget while it only lived behind /downloads'
  sign-in gate).

  None of the six below can render on the FIRST paint of this component —
  `PreviewCard`/`FetchedAd`/`ResultOffer` need `metadata`, which does not
  exist until a fetch resolves; `FloatingDownloadProgress` needs a queued
  task; `QuotaGate` needs the storage ceiling to actually be hit;
  `DownloadCompleteAd` needs a finished transfer. Every one was a STATIC
  import anyway, so 100% of visitors — landing's overwhelming majority, who
  paste nothing — paid for all six on load. `PreviewCard` in particular
  already had this exact split one call site over: `downloader.tsx` dynamic-
  imports it, this file didn't. None of these six need to exist in
  server-rendered HTML — they render from client state that is null on the
  server regardless.
*/
const PreviewCard = dynamic(() => import("@/features/downloader/preview-card").then((m) => m.PreviewCard), { ssr: false });
const FloatingDownloadProgress = dynamic(
  () => import("@/features/downloads/floating-progress").then((m) => m.FloatingDownloadProgress),
  { ssr: false },
);
const QuotaGate = dynamic(() => import("@/features/downloads/quota-gate").then((m) => m.QuotaGate), { ssr: false });
const DownloadCompleteAd = dynamic(
  () => import("@/features/monetization/download-complete-ad").then((m) => m.DownloadCompleteAd),
  { ssr: false },
);
const FetchedAd = dynamic(() => import("@/features/monetization/fetched-ad").then((m) => m.FetchedAd), { ssr: false });
const ResultOffer = dynamic(() => import("@/features/monetization/result-offer").then((m) => m.ResultOffer), { ssr: false });

/*
  🔴 The "Saved. What next?" panel (DiscoveryGateway) is GONE from here too
  (owner, 2026-10-04). It had already been taken off the public downloader on
  2026-09-07 for being a third thing asking for attention after the one job the
  visitor came for; the same objection applies on /downloads, where it arrived
  as a card of its own on top of a finished download.

  Removed with it: `features/downloads/hub-warmup.tsx`, which existed only to
  warm this chunk and `router.prefetch` every route the panel linked to on each
  visit — speculative RSC payloads for a panel that no longer renders.

  `lib/download-hub/*` stays: the admin page and the impressions/waitlist routes
  still read it.
*/

/** Large paste box + preview that enqueues into the in-app download manager
 * (real progress / pause / resume), with supported-platform badges. */
/**
 * `surface` picks the palette this box sits on. "hero" is the original
 * white-on-purple treatment; "card" is the light card the download page's
 * reference design puts it on (public/new downloadpage.jpg), where white text
 * and white/10 fills would be invisible.
 */
export function DownloadBox({
  surface = "hero",
  /**
   * Operator-declared platform health, resolved at the server page and threaded
   * down (Feature: platform status, 2026-08-11).
   *
   * 🔴 A PROP, not a fetch. This component is `"use client"` — it cannot read
   * the settings store, and turning it into a server component to do so would
   * cost the download page its whole interactive paste flow.
   */
  platformStatus,
  /** Admin "Feature visibility" switch for the batch downloader (§34).
   *  Resolved on the server page and threaded down, for the same reason
   *  `platformStatus` is: this component is `"use client"` and cannot read
   *  the settings store itself. Defaults ON so a caller that doesn't know
   *  behaves exactly as the feature's own default does. */
  multiLink = DEFAULT_MULTI_LINK_PUBLIC,
  /** Rendered between the paste box and the Multi-Link block — see below. */
  afterForm,
  /** owner 2026-12-03: the total downloads beside the platforms line (lib/downloads/public-count.ts); null: nothing shown */
  downloadCount = null,
}: {
  downloadCount?: { value: number; sample: boolean } | null;
  /** "frenz" — the redesigned Home (design/Main.dc.html): the batch card is rendered by the page, outside this box. */
  surface?: "hero" | "card" | "frenz";
  platformStatus?: PlatformStatusMap;
  multiLink?: MultiLinkPublicConfig;
  afterForm?: ReactNode;
} = {}) {
  const frenz = surface === "frenz";
  const onCard = surface !== "hero";
  const [url, setUrl] = useState("");
  /*
    A platform tile names itself in the placeholder (Download page refinement,
    2026-10-09: "all icons interactive"). `null` is the default short line.
  */
  const [picked, setPicked] = useState<string | null>(null);
  const [morePlatforms, setMorePlatforms] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const { status, metadata, error, fetchMetadata, reset } = useDownloader();
  const [justQueued, setJustQueued] = useState(false);

  // Discovery Gateway™ context for the most recent save. The Hub is where a
  // signed-in user downloads, so this is the surface where a recommendation is
  // MOST actionable — they already have an account to act with.
  const { countDownload } = useGatewayMemory();
  const { user } = useUser();
  const { plan, ready: planReady } = useEntitlements();
  const { items: historyItems, clearHistory } = useHistory();
  // The storage gate for the signed-in paste box, mirroring the public downloader.
  const [gate, setGate] = useState<{ open: boolean; usedBytes: number; count: number; limitBytes: number }>({
    open: false,
    usedBytes: 0,
    count: 0,
    limitBytes: 0,
  });

  // The download-complete ad opens while the file PREPARES, before it arrives (owner, 2026-11-27: "all download complete
  // ads should show before download start") — once per download, from the manager's own preparing beat.
  const [completeAdOpen, setCompleteAdOpen] = useState(false);
  useEffect(() => onDownloadPreparing(() => setCompleteAdOpen(true)), []);

  const isBusy = status === "fetching";
  const hasDownloadActivity = useHasDownloadActivity();

  /*
    A resolved fetch now TAKES the user to the result card (owner, 2026-08-25).
    The card sits below the Install banner, the ＋Multiple Links block and the
    supported-platforms strip, so without this the fetch completes off-screen
    and reads as nothing having happened. Shared hook, not a local effect —
    `features/downloader/downloader.tsx` is the other paste box and runs the
    same behaviour from the same place.
  */
  const resultRef = useRef<HTMLDivElement | null>(null);
  useScrollToResult(resultRef, metadata?.id);

  const startFetch = () => {
    const checked = checkSourceUrl(url);
    if (!checked.ok) {
      setValidationError(checked.message);
      return;
    }
    setValidationError(null);
    warmFloatingProgress();
    void fetchMetadata(checked.url);
  };

  // Prefill + auto-fetch from a ?u= link (the home Download bars route here).
  useEffect(() => {
    const u = new URLSearchParams(window.location.search).get("u");
    if (!u) return;
    setUrl(u);
    const checked = checkSourceUrl(u);
    if (!checked.ok) return;
    warmFloatingProgress();
    void fetchMetadata(checked.url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
        setValidationError(null);
      }
    } catch {
      setValidationError("Clipboard blocked — paste manually.");
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    startFetch();
  };

  const onDownload = (formatId: string, kind: MediaKind) => {
    if (!metadata) return;
    // a guest's second download opens the sign-up prompt instead (lib/downloads/guest-gate.ts, 2026-11-27)
    if (guestSignInRequired()) return;
    // Over the plan ceiling → open the upgrade-or-clear gate instead of starting.
    // Fail open until entitlements resolve so a paid visitor is never wrongly held.
    const limitBytes = planReady ? limitForPlan(plan) : Infinity;
    const usedBytes = totalUsedBytes(historyItems);
    if (usedBytes >= limitBytes) {
      setGate({ open: true, usedBytes, count: historyItems.length, limitBytes });
      return;
    }
    const fmt = metadata.formats.find((f) => f.formatId === formatId);
    // In-app background download: streamed with live progress in the floating
    // card, the page stays fully usable, and the user NEVER lands on a raw
    // file/Quick Look page (the old link-navigation stranded iOS there). The
    // manager saves to the on-device library, records history, and hands the
    // file to the device (share-sheet Save on iOS, direct save elsewhere).
    startDownload({
      url: metadata.sourceUrl,
      formatId,
      kind,
      title: metadata.title,
      thumbnail: metadata.thumbnail,
      platform: metadata.platform,
      platformName: metadata.platformName,
      qualityLabel: fmt?.label ?? (kind === "audio" ? "Audio" : kind === "image" ? "Image" : "Video"),
    });
    setJustQueued(true);
    setTimeout(() => setJustQueued(false), 2400);
    countDownload();
  };

  /*
   * Auto Download: honour the rail's toggle by starting the best rendition as
   * soon as metadata resolves, instead of rendering the picker.
   *
   * `autoStartedFor` guards against re-firing — this effect re-runs whenever
   * metadata changes identity, and without the guard a re-render would enqueue
   * the same file twice.
   */
  const autoStartedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!metadata || !getAutoDownload()) return;
    if (autoStartedFor.current === metadata.id) return;
    const chosen = pickFormat(metadata.formats, getPreferredQuality());
    if (!chosen) return;
    autoStartedFor.current = metadata.id;
    onDownload(chosen.formatId, chosen.kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metadata]);

  const clear = () => {
    setUrl("");
    setValidationError(null);
    reset();
  };

  const pickPlatform = useCallback((id: PlatformId) => {
    setPicked(platformLinkPhrase(id));
    inputRef.current?.focus();
  }, []);
  const toggleMore = useCallback(() => setMorePlatforms((v) => !v), []);

  /*
    🔴 NOTHING BELOW THE INPUT RE-RENDERS WHILE SOMEONE TYPES.

    `url` is local state, so every keystroke renders this component — and it
    used to render the Multi-Link card (with its entitlements hook) and all nine
    platform tiles with it, and run `detectPlatform` twice. The two blocks are
    built once per real change of their own inputs instead, and the platform is
    detected once per URL.
  */
  const multiLinkBlock = useMemo(() => (frenz ? null : <MultiLinkButton config={multiLink} surface={onCard ? "card" : "hero"} />), [multiLink, frenz, onCard]);
  const platformsStrip = useMemo(
    () => frenz ? (
      /* The design's one line of names (design/Main.dc.html); "+N more" opens the full, tappable grid with each platform's status. */
      <>
        <div className="flex items-center gap-3 px-2 pb-[3px] pt-[13px]">
          <p className="m-0 min-w-0 flex-1 text-[14px] text-[#6e6e7e] dark:text-frenz-muted">
            {FRENZ_PLATFORM_NAMES.join(", ")}{" "}
            <button type="button" onClick={toggleMore} aria-expanded={morePlatforms} className="font-bold text-[#4f5bf0] hover:text-frenz-violet dark:text-frenz-blue">
              {morePlatforms ? "Show less" : `+${FRENZ_MORE_COUNT} more`}
            </button>
          </p>
          {/* owner 2026-12-03: the number, and a title that cannot be read as one platform's downloads — the total on
              Frenzsave, every file counted. "Sample total" while the admin's test switch is on. */}
          {downloadCount ? (
            <p className="m-0 shrink-0 text-right leading-none" title={downloadCount.sample ? "" : "Files saved on Frenzsave, all platforms"}>
              <span className="block text-[15px] font-bold tabular-nums text-frenz-ink">{formatCompactNumber(downloadCount.value)}</span>
              <span className="mt-1 block text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#8f8f9f] dark:text-frenz-muted">
                {downloadCount.sample ? "Sample total" : "Total downloads"}
              </span>
            </p>
          ) : null}
        </div>
        {morePlatforms ? (
          <SupportedPlatforms surface="light" className="mt-3" statuses={platformStatus} onPick={pickPlatform} expanded onToggleMore={toggleMore} />
        ) : null}
      </>
    ) : (
      <SupportedPlatforms
        surface={onCard ? "light" : "onGradient"}
        className="mt-4"
        statuses={platformStatus}
        onPick={pickPlatform}
        expanded={morePlatforms}
        onToggleMore={toggleMore}
      />
    ),
    [frenz, onCard, platformStatus, pickPlatform, morePlatforms, toggleMore, downloadCount],
  );
  const detected = useMemo(() => (url ? detectPlatform(url) : null), [url]);

  return (
    <div className="w-full">
      {/*
        🔴 The above-the-fetch-box placement, on the surface that actually has
        the landing's fetch box (2026-08-30).

        It was added to `Downloader` only — which renders on the ~148 generated
        SEO pages, on /home and in the guest library, but NOT on the marketing
        landing page. The landing's paste card is THIS component. So the zone the
        owner asked for ("above the fetch card") rendered on every page except
        the one they were looking at, and a browser check on `/` found no ad
        element at all.

        Same zone id as `Downloader`'s, deliberately: it is one placement in the
        operator's terms — "above the paste box" — and splitting it into two
        would mean seeding two rows to fill one conceptual slot.

        Only on the CARD surface. On the hero gradient the paste box sits inside
        a coloured panel where a white ad card has no ground to sit on, and the
        hero is the LCP element on the page with the 1.6s budget.
      */}
      {/*
        🔴 NOTHING HERE (owner, 2026-08-30: "the video ad slot shouldnt be in
        the hero, the sections starts from below the cloud storage section").

        An `AdSurface` for `downloader_above_fetch` was added here so the
        landing's paste card would carry the above-the-fetch-box unit. Measured
        live, that put a 348x619 video at y=277 — directly under the hero H1 and
        above the paste box, inside the hero block that also holds the Cloud
        storage card. The hero is the first thing a visitor sees and the LCP
        element on the page with the 1.6s budget, and an ad is not what should
        greet them.

        The zone is NOT removed — `Downloader` still renders it on the ~148
        generated downloader pages, where the paste box is the page's content
        rather than its hero. On the landing, ad slots now begin below the hero,
        at the section breaks.
      */}
      {/*
        On the card the form draws no box of its own (Download page refinement,
        2026-10-09: "clean white card, avoid nested containers") — the grey well
        it used to sit in was a third frame inside the card and the input's own
        gradient rim. The hero keeps its glass well: there it is the ground.
      */}
      {frenz ? (
        /* The redesigned Home's paste box (design/Main.dc.html): the link well on the input fill with Paste inside it, the
           gradient Download button under it. Same handlers, same validation, same fetch as every other surface. */
        <form onSubmit={onSubmit} className="flex flex-col gap-2.5">
          {/* the design's paste box (owner, 2026-11-28, design/frenzsave-hero-bricks.html: "the hero and placeholder exactly
              like that … only the placeholder might become dark in dark mode") — light values from the file, dark tokens in dark */}
          <div className="flex h-[60px] items-center gap-[11px] rounded-[21px] bg-[#f5f4f9] pl-4 pr-1.5 focus-within:ring-2 focus-within:ring-frenz-violet/40 dark:bg-frenz-fill">
            <LinkIcon size={21} className="shrink-0 text-[#6c3cf0] dark:text-frenz-violet" />
            <input
              ref={inputRef}
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={picked ? `Paste ${picked}` : PASTE_LINK_PLACEHOLDER}
              aria-label="Video or image link"
              className="min-w-0 flex-1 bg-transparent text-base text-frenz-ink outline-none text-ellipsis placeholder:text-[#8f8f9f] dark:placeholder:text-frenz-muted"
            />
            {url ? (
              <button type="button" onClick={clear} aria-label="Clear — paste a different link" className="flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-frenz-muted active:scale-90">
                <X className="h-4 w-4" strokeWidth={2.6} aria-hidden />
              </button>
            ) : null}
            <button
              type="button"
              onClick={handlePaste}
              aria-label="Paste link from clipboard"
              className="h-[46px] shrink-0 rounded-[15px] bg-white px-[17px] text-[15px] font-bold text-[#6c3cf0] shadow-[0_1px_2px_rgba(30,20,70,0.06),0_4px_10px_-4px_rgba(30,20,70,0.12)] transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet dark:bg-frenz-card dark:text-frenz-violet"
            >
              Paste
            </button>
          </div>
          <button
            type="submit"
            disabled={isBusy}
            aria-busy={isBusy || undefined}
            className="flex h-[60px] items-center justify-center gap-2.5 rounded-[18px] bg-[linear-gradient(180deg,#22222d,#0c0c12)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_14px_30px_-14px_rgba(12,12,18,0.55)] font-heading text-[18.5px] font-bold transition dark:bg-frenz-ink dark:bg-none dark:text-frenz-page active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {isBusy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <DownloadIcon size={21} strokeWidth={2.4} />} Download
          </button>
        </form>
      ) : (
        <form onSubmit={onSubmit} className={cn(onCard ? "" : "rounded-2xl bg-white/10 p-1.5 ring-1 ring-inset ring-white/15")}>
          <div className={cn("flex flex-col sm:flex-row", onCard ? "gap-3" : "gap-2")}>
            {/*
              🔴 THE PURPLE STRIPE GOES AROUND THE PLACEHOLDER (owner, 2026-08-11:
              "the stripe … is supposed to be around this placeholder and not the
              parent container, and the stripe should be a bit bigger … so it can
              fill in the existing white line around the placeholder").

              It was first built as a `p-px` wrapper around the whole paste CARD.
              That is one level too high: the thing the owner pointed at is the
              input, and the card's own edge is a different boundary.

              So the gradient sits here, and at `p-0.5` (2px) rather than a
              hairline — it now OCCUPIES the pale ring the input used to draw for
              itself, instead of adding a second line beside it. The input's
              `ring-1 ring-border` is removed for exactly that reason: a grey
              hairline immediately inside a violet one reads as a double border,
              which is the same mistake already corrected once on the card.

              Radii differ by 2px (0.9rem outer / 0.7rem inner) so the inner corner
              sits concentrically inside the outer one. Equal radii leave a visibly
              thick spot at each corner.

              Focus moves to the WRAPPER (`focus-within`) because the input no
              longer owns a ring. It is a real 2px ring plus a halo, not a colour
              change — a gradient that merely brightens is not a focus indicator
              anyone can see, and this is the primary control on the page.
            */}
            <div className="relative flex-1 rounded-[0.9rem] bg-gradient-to-r from-blue-500 via-violet-500 to-purple-500 p-0.5 transition focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-1 focus-within:ring-offset-transparent">
              {/*
                The short placeholder (Download page refinement, 2026-10-09): the old
                line listed four platforms and was cut off mid-word on every phone.
                The platforms are in the grid below; this only says what to do.
                `text-base` (16 px) is load-bearing: anything smaller makes iOS
                Safari zoom the page when the field takes focus. Only the
                PLACEHOLDER is set at 15 px — that does not trigger the zoom — so
                the whole line fits beside the Paste button on a 390 px phone.
              */}
              <input
                ref={inputRef}
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={picked ? `Paste ${picked}...` : `${PASTE_LINK_PLACEHOLDER}...`}
                aria-label="Video or image link"
                className={`h-[3.25rem] w-full rounded-[0.7rem] bg-background px-4 ${url ? "pr-36" : "pr-[6.25rem]"} text-base text-foreground outline-none text-ellipsis placeholder:text-[15px] placeholder:text-slate-400 dark:placeholder:text-white/40`}
              />
              <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
                {url ? (
                  /*
                    🔴 THIS is the button the landing page actually renders — the
                    earlier "make it visible" fix (2026-08-17) landed on
                    features/downloader/downloader.tsx, a component the landing
                    page never mounts (it renders THIS file, download-box.tsx,
                    per the 2026-08-16 "landing = DownloadPageCore" merge). Same
                    two bugs as that fix: `pr-24` didn't grow to fit this
                    button's width, so it overlapped the pasted URL text; and
                    `bg-secondary`/`ring-border` are only a few points of
                    lightness from `bg-background`, so a filled circle in those
                    tokens is invisible on this near-white input. `foreground`
                    is always the opposite pole from `background` in this token
                    system, so `bg-foreground/10` + `ring-foreground/20` give
                    real contrast in both themes.
                  */
                  <button
                    type="button"
                    onClick={clear}
                    aria-label="Clear — paste a different link"
                    title="Clear"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground/10 text-foreground ring-1 ring-inset ring-foreground/20 transition hover:bg-rose-500/15 hover:text-rose-600 hover:ring-rose-500/40 active:scale-90 dark:hover:text-rose-400"
                  >
                    <X className="h-4 w-4" strokeWidth={2.75} />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={handlePaste}
                  aria-label="Paste link from clipboard"
                  className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] bg-white px-2.5 text-sm font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.08)] ring-1 ring-inset ring-slate-200 transition hover:bg-slate-50 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:bg-white/10 dark:text-white dark:ring-white/15 dark:hover:bg-white/15"
                >
                  <ClipboardPaste className="h-4 w-4" aria-hidden /> Paste
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={isBusy}
              aria-busy={isBusy || undefined}
              className="inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-violet-600 px-7 text-[17px] font-semibold text-white shadow-[0_10px_22px_-12px_rgba(79,70,229,0.75)] transition hover:opacity-95 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-60"
            >
              {isBusy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Search className="h-5 w-5" aria-hidden />} Save
            </button>
          </div>
        </form>
      )}

      {/*
        Whatever the page wants between the paste box and the Multi-Link block.

        `/downloads` and the landing pass the Install banner here (owner's
        reference screenshot, 2026-08-25: paste box first, Install under it,
        Multi-Link under that). A slot rather than importing the banner
        directly, because this component also renders on surfaces that have no
        install prompt at all, and the ORDER is the thing the reference
        specifies — not a new dependency for this file.
      */}
      {afterForm}

      {/*
        The waiting-state video — same placement, same rule, on the landing's
        paste card. Unmounts the instant the fetch resolves, so it fills the wait
        and never covers the result.
      */}
      <PreparingAd active={isBusy} />

      {/*
        The secondary control, directly below the primary paste box, expanding
        INLINE rather than navigating anywhere. The single-link flow above it is
        untouched: this adds a capability beside it, it does not wrap or replace
        it.
      */}
      {multiLinkBlock}

      {validationError || error ? (
        <p role="alert" className={cn("mt-2 text-sm font-medium", onCard ? "text-rose-500" : "text-rose-300")}>{validationError ?? (error ? failureCopyFor(error, planReady && plan === "free") : null)}</p>
      ) : null}
      {justQueued ? (
        <p className={cn("mt-2 text-sm font-medium", onCard ? "text-emerald-600 dark:text-emerald-400" : "text-emerald-300")}>Added to your downloads ↓</p>
      ) : null}

      {/*
        ── ONE component, shared with the landing page (owner, 2026-08-10) ─────
        "make the supported platform and logos in the landing page be the same in
        the download page with same structure, the logos below the supported
        text."

        This was a SECOND, hand-rolled copy of the same strip: its own label
        ("Supported:" vs "Platforms supported"), its own tiles (8px-radius
        gradient squares tinted per platform vs white squircles carrying each
        brand's real colour), and its own layout (a wrapping inline row vs label
        above, logos below).

        It is now the landing's `SupportedPlatforms`, which is the actual fix
        rather than restyling this copy to match. Two copies of a shared strip is
        how "I changed it and it still looks the same" happens — you change the
        branch the owner is not looking at. Same trap the Wallpaper CTA was
        collapsed out of.

        It lists the SAME EIGHT platforms in the SAME ORDER — `SUPPORTED_PLATFORMS`
        and `[...FLAGSHIP_IDS, youtube, telegram]` were already identical — so
        nothing is added or dropped here; only the duplicate definition goes.

        `surface` carries the one real difference between the two placements: on
        the downloads dashboard it sits on a card, in the hero it sits on the
        purple gradient, and the label needs different ink for each.
      */}
      {platformsStrip}

      {/* The detected-platform confirmation stays — it is live feedback about the
          URL the visitor just pasted, not part of the static strip, and folding
          it into the shared component would put a downloader concern inside a
          marketing one. */}
      {detected && detected.id !== "generic" ? (
        <p className={cn("mt-2 text-xs font-medium", onCard ? "text-foreground" : "text-white/80")}>
          Detected {detected.name}
        </p>
      ) : null}
      {/* Telegram is genuinely slower (authenticated MTProto, not a plain CDN
          pull) — see the identical note in features/downloader/downloader.tsx,
          the other surface this same warning lives on. */}
      {detected?.id === "telegram" ? (
        <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
          Telegram downloads can take up to a minute to prepare — that&apos;s normal.
        </p>
      ) : null}

      {metadata ? (
        /* `scroll-mt-24` clears the sticky app bar — without it `block: "start"`
           parks the top of the result underneath it. */
        <div ref={resultRef} className="scroll-mt-24 text-foreground">
          {/* The download-result ad, above the result — same placement as the
              landing flow. Renders nothing until the zone is filled. */}
          <FetchedAd key={`ad-${metadata.id}`} />
          <PreviewCard metadata={metadata} phase="idle" onDownload={onDownload} />
          {/* Decision-engine offer (ad / affiliate / upgrade), keyed per result. */}
          <ResultOffer key={metadata.id} />
        </div>
      ) : null}

      {/* Live progress / completion card (singleton — no-op if the app shell
          already mounted one). Mounted only once this tab has a download: rendering it
          fetches its code, and framer-motion with it, on every visit (2026-10-26). */}
      {/* mounted with the RESULT, not after the first download (owner, 2026-10-30: the Save button "doesn't respond
          immediately"): its chunk loaded on the tap, so on a phone the card appeared up to a second late. It renders
          nothing until a download exists, and a result only exists after the visitor fetched — no cold-entry weight. */}
      {hasDownloadActivity || metadata ? <FloatingDownloadProgress /> : null}

      {/* After-download ad — renders nothing until a transfer completes AND the
          download_complete zone is filled. */}
      <DownloadCompleteAd open={completeAdOpen} onClose={() => setCompleteAdOpen(false)} />

      {/* Plan storage gate — upgrade or clear when over the ceiling. Mounted on its first open, as the
          public downloader does: rendering it fetched its code and framer-motion on every visit (2026-10-26).
          `limitBytes` is 0 until the gate has opened once, and stays set so a close can animate. */}
      {gate.open || gate.limitBytes > 0 ? (
        <QuotaGate
          open={gate.open}
          usedBytes={gate.usedBytes}
          count={gate.count}
          limitBytes={gate.limitBytes}
          plan={plan}
          signedIn={!!user}
          onClearHistory={clearHistory}
          onClose={() => setGate((g) => ({ ...g, open: false }))}
        />
      ) : null}
    </div>
  );
}

/** The redesigned Home's one-line platform list: the first four, by the names people use. */
const FRENZ_SHORT_NAME: Partial<Record<PlatformId, string>> = { tiktok: "TikTok", instagram: "Instagram", twitter: "X", snapchat: "Snapchat" };
const FRENZ_PLATFORM_NAMES = SUPPORTED_PLATFORMS.slice(0, 4).map((id) => FRENZ_SHORT_NAME[id] ?? id);
/** The real count behind "+N more" — every other platform the grid lists. */
const FRENZ_MORE_COUNT = SUPPORTED_PLATFORMS.length + MORE_PLATFORMS.length - FRENZ_PLATFORM_NAMES.length;
