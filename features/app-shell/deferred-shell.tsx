"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { PageTranslation } from "@/components/i18n/page-translation";
import { SelfAdsGate } from "@/features/ads-platform/serve/self-ads-gate";
import { FrenzAiPromoTrigger } from "@/features/ai/promo/frenz-ai-promo-trigger";
import { GuestSignInTrigger } from "@/features/downloads/guest-sign-in-trigger";
import { UpgradeProTrigger } from "@/features/monetization/upgrade-pro-trigger";
import { MediaProtection } from "@/features/media/media-protection";
import { VastDownloadCompleteTrigger } from "@/features/monetization/vast-interstitial/download-complete-trigger";
import { ReferralBannerTrigger } from "@/features/rewards/referral-banner-trigger";
import { StreakTracker } from "@/features/streaks/streak-tracker";

// its own chunk: no page carries it at first paint (the cold-entry budget)
const DownloadingNowMount = dynamic(() => import("@/features/social/downloading-now-mount").then((m) => m.DownloadingNowMount), { ssr: false });

/**
 * The app-wide islands that do NOT need to exist during the first hydration
 * task — mounted one paint later.
 *
 * ── Why this is the LCP lever (owner, 2026-08-10: "I want performance green") ─
 * This project measured, back in July, that the landing's LCP lands at the END
 * OF THE FIRST HYDRATION TASK rather than when the hero's bytes arrive. The
 * current numbers say the same thing: FCP 1.4s against LCP 4.3s and TTI 9.9s,
 * with CLS at 0.001 and TBT at 60ms — nothing is shifting and nothing is
 * blocking, the largest element simply cannot finish painting until React has
 * worked through the tree.
 *
 * Five components were hydrating in that task on EVERY page, and not one of
 * them is needed for the first paint or the first tap:
 *
 *   • CommandCenterMount  — a keydown listener for ⌘K
 *   • RegisterServiceWorker — should run after load by definition
 *   • GlobalErrorCapture  — a window error handler
 *   • WebVitals           — reports metrics that are still being collected
 *   • AnalyticsTracker    — already debounces its own flush
 *
 * They are the same shape of cost `DeferredAdFurniture` was created to solve,
 * so they use the same proven pattern rather than a new one: code-split out of
 * the initial bundle, mounted on the frame AFTER first paint.
 *
 * ── Nothing here is lost by waiting ──────────────────────────────────────────
 * This is the part that makes deferral safe rather than merely faster:
 *
 *   • `web-vitals` reads from PerformanceObserver with `buffered: true`, so
 *     entries that occurred BEFORE it attached are still delivered. LCP and CLS
 *     are reported in full.
 *   • The service worker is registered after load in every recommendation
 *     Google publishes; registering it during hydration competes with the page
 *     it is meant to accelerate.
 *   • ⌘K cannot be pressed before the page has painted.
 *   • The analytics tracker reads `usePathname` and debounces; a two-frame
 *     delay is inside its existing debounce window.
 *
 * The one genuine trade-off is `GlobalErrorCapture`: an exception thrown in the
 * first two frames is no longer captured. That is a narrow window, and the
 * alternative is charging every visitor a slower first paint to catch it.
 *
 * ── 🔴 What this must NOT become ─────────────────────────────────────────────
 * There is a standing rule in this codebase against global runtime that touches
 * NAVIGATION — root-layout client components that patch `pushState` or observe
 * `<html>` have silently broken App Router prefetch here before. Deferring WHEN
 * an existing island mounts does not touch navigation. Adding anything to this
 * file that does would.
 */

const StorageFullGate = dynamic(
  () => import("@/features/downloads/storage-full-gate").then((m) => m.StorageFullGate),
  { ssr: false },
);
const CommandCenterMount = dynamic(
  () => import("@/features/navigation/command-center-mount").then((m) => m.CommandCenterMount),
  { ssr: false },
);
const RegisterServiceWorker = dynamic(
  () => import("@/features/notifications/register-sw").then((m) => m.RegisterServiceWorker),
  { ssr: false },
);
const GlobalErrorCapture = dynamic(
  () => import("@/features/app-shell/global-error-capture").then((m) => m.GlobalErrorCapture),
  { ssr: false },
);
const WebVitals = dynamic(() => import("@/features/perf/web-vitals").then((m) => m.WebVitals), {
  ssr: false,
});
const AnalyticsTracker = dynamic(
  () => import("@/features/analytics/analytics-tracker").then((m) => m.AnalyticsTracker),
  { ssr: false },
);

export function DeferredShell() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    /*
      Two rAFs: the first fires before paint, the second after it. That keeps
      this work off the critical paint while still mounting within a frame or
      two — `requestIdleCallback` was tried for the ad furniture and pushed the
      first ad request past five seconds on a busy page, which is the opposite
      of the goal here.
    */
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setMounted(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  if (!mounted) return null;

  /*
    The product subdomains (ad.frenzsave.com 2026-12-04, ai.frenzsave.com 2026-12-05) are plain information sites: no service worker (it would install the app's cache
    on a host that is not the app), no download, streak, ad or sign-in machinery. Errors, vitals and page views only.
  */
  if (/^(ad|ai|wallpapers|me|exclusive)\./i.test(window.location.hostname)) {
    return (
      <>
        <GlobalErrorCapture />
        <WebVitals />
        <AnalyticsTracker />
      </>
    );
  }

  return (
    <>
      {/*
        App-wide media protection — two delegated listeners, nothing rendered.

        Statically imported rather than `next/dynamic`ed like its five
        neighbours, deliberately: the module is a few hundred bytes, and a
        sixth code-split chunk would cost a network round trip worth more than
        the bytes it saves. It is still off the critical path — this whole
        component mounts two frames after first paint.

        Waiting those two frames is free here: the iOS half of the protection
        is pure CSS (see globals.css) and therefore active before hydration,
        and the half this mounts only answers a right-click or a ~500ms
        long-press, neither of which can complete in 32ms.

        Per this file's own rule: it touches no navigation, no history and no
        DOM tree — only `contextmenu` and `dragstart`.
      */}
      <MediaProtection />
      {/*
        Whole-page translation for a language other than English (owner, 2026-10-15). One
        cookie read for an English visitor; the translator is a dynamic import.
      */}
      <PageTranslation />
      {/*
        Daily streak: records today's activity once per page open and raises
        the celebration when the SERVER says to. Mounted here so landing,
        download, wallpapers, feed and profile all credit the same day through
        one call, two frames after first paint — it can never compete with LCP,
        hero rendering or PWA startup. The celebration itself is code-split and
        only fetched on the one day a year it plays.
      */}
      <StreakTracker />
      {/*
        The post-download skippable video ad, armed on EVERY page (owner,
        2026-08-30: "landing pages and download, history and all pages").

        Statically imported like MediaProtection above, and for the same reason
        it is safe to be: it is one `addEventListener` and ONE STRING import —
        deliberately not the download manager, which would drag analytics, the
        history store and IndexedDB onto every page and through the landing
        budget. The ad itself (config, VAST request, player) stays behind a
        dynamic import that only runs once a download actually completes.
      */}
      <VastDownloadCompleteTrigger />
      {/*
        Paid campaigns (Ad Platform Part 5): the full-screen moments. A few hundred bytes until the shared inventory
        says a campaign is live; the layer itself is a dynamic import.
      */}
      <SelfAdsGate />
      {/*
        The referral banner after a download, from the 3rd on (owner,
        2026-10-07) — guests included, every kind of download. Same weight
        rule as the ad above: one listener and one string; the banner is a
        dynamic import that loads only when it is about to show, and it waits
        for the ad to close rather than stacking on it.
      */}
      <ReferralBannerTrigger />
      {/* "Chat and meet others downloading on Frenz" 10 s after a download, members only, on every page (2026-12-12) */}
      <DownloadingNowMount />
      {/*
        The storage ceiling gate. Mounted globally because the download MANAGER
        is what refuses now, and it refuses from every surface — the batch panel
        and wallpaper saves included, both of which used to bypass the two
        per-surface checks entirely. Renders null until a refusal happens, and
        the dialog itself is dynamic, so a visitor nowhere near their limit
        downloads none of it.
      */}
      <StorageFullGate />
      {/*
        A guest's second download opens the sign-up prompt (owner, 2026-11-27 — lib/downloads/guest-gate.ts). One
        listener and one string until it fires; the prompt is a dynamic import.
      */}
      <GuestSignInTrigger />
      {/* the daily-limit Upgrade to Pro, full screen (owner, 2026-11-27) — one listener; the sheet is a dynamic import */}
      <UpgradeProTrigger />
      {/*
        The Frenz AI popup on the landing and the Download page, 5 s in, at most 5 times a week (owner, 2026-12-05 —
        lib/ai/promo.ts). One timer on those two pages only; the popup is a dynamic import fetched when it shows.
      */}
      <FrenzAiPromoTrigger />
      <CommandCenterMount />
      {/* never on download.frenzsave.com: the app's offline cache belongs to frenzsave.com, not to the downloader site */}
      {/^download\./i.test(window.location.hostname) ? null : <RegisterServiceWorker />}
      <GlobalErrorCapture />
      <WebVitals />
      <AnalyticsTracker />
    </>
  );
}
