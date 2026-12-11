"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { isPlayerOpen, onPlayerChange, SAVED_TO_DEVICE_EVENT } from "@/features/downloads/player-store";
import type { EligibleAd } from "@/lib/ads-platform/eligibility";
import type { AdPageContext } from "@/lib/ads-platform/catalog";
import { HISTORY_STORY_AD_EVENT, type HistoryStoryAdRequest } from "@/lib/ads-platform/history-story-event";
import { AI_VIDEO_SAVE_EVENT } from "@/lib/ads-platform/moment-events";
import { PAID_REWARD_EVENT, type PaidRewardRequest } from "@/lib/ads-platform/paid-reward-event";
import { bundledPool, REWARD_EVENT_PLACEMENTS } from "@/lib/ads-platform/reward-bundle";
import { pickNextNoRepeat } from "@/lib/ads-platform/rotation";
import { claimMoment, lastShownCr, mayShowAgain, nextFromPool, pageForPath, poolFor, recordShown } from "@/lib/ads-platform/serving-state";
import { MOMENT_SLOTS } from "@/lib/ads-platform/slot-moments";
import { providerOrder, resolveSlotProvider } from "@/lib/ads-platform/slot-registry";
import { DOWNLOAD_PREPARING_EVENT, type DownloadPreparingDetail } from "@/lib/downloads/completion-event";
import { mayServeSlot } from "@/lib/monetization/ad-inventory-shape";
import { RETURN_INTERSTITIAL_ENABLED } from "@/lib/monetization/return-interstitial";
import { anotherModalOpen } from "@/lib/ui/modal-open";
import { peekAdInventory } from "@/features/monetization/ad-inventory-client";

import { peekSelfAds } from "../serving-client";
import { isWarmed, mayWarm, takeWarmed, warm } from "./moment-warm";
import { SelfInterstitial } from "./self-interstitial";

/**
 * The paid full-screen MOMENTS — one listener set for the whole site.
 *
 *   download-complete  DOWNLOAD_COMPLETED_INTERSTITIAL, only after the manager
 *                      says a file really landed. While the media viewer is
 *                      open (the file still waiting on "Save to device") it
 *                      waits for the save or the close — never over the save.
 *   AI video save      REWARD_VIDEO beside the save that has ALREADY started.
 *                      Never a gate (standing rule: no reward ads for AI
 *                      access) — Continue and close work from the first frame.
 *   return             INTERSTITIAL when someone comes back after ≥5 s away,
 *                      at most once per the format's admin gap (120 s seeded).
 *   History viewer     INTERSTITIAL (image or video) after every 3 media
 *                      watched in History (0243). The player asks; its "every
 *                      3 media" is the frequency rule, so the format's gap is
 *                      not applied (as Stories), and the page is always
 *                      `history` — the gallery also lives on / and /downloads.
 *
 * Each moment reads the payload already in memory (no request at the moment),
 * picks the next ad that is NOT the one shown last, and claims the moment so
 * the network unit for the same moment stands down — one ad per moment.
 * A batch of twelve files is ONE moment.
 */
/*
  🔴 DOWNLOAD COMPLETE = TWO VIDEO ADS, 15 s EACH (owner, 2026-12-01): "show two different videos 15 s each — the first plays and
  ends, the second 15 s ad starts at once". The second is chosen with the first (a different creative, video only); each plays
  to its own end or to 15 s, whichever is first; the second starts the moment the first is over; after the second the ad closes.
  With no second video available the moment is the single ad it always was. The download's "watched" flag is set when the
  sequence ends, so closing early still stops a preparing download as before.
*/
const SEGMENT_SECONDS = 15;
const AWAY_MS = 5_000;
/** a batch's completions arrive within seconds of each other */
const SAME_MOMENT_MS = 15_000;

interface Showing {
  ad: EligibleAd;
  placement: string;
  page: string;
  reward: boolean;
  /** 2026-12-10: the view events this ad's OWN campaign takes (reward_video_* or interstitial_view) — a bundled moment can show either */
  rewardEvents: boolean;
  slot: string | undefined;
  /** 0243: told when the ad closes (the History viewer completes its advance) */
  after?: () => void;
  /** 0203: a download reward GATE — what to say, and who to tell how it ended */
  gate?: { text: string; onComplete: () => void; onDismiss: () => void; done: boolean };
  /** 2026-11-27: the download-complete ad played while a download prepares — cut short, it stops that download */
  prep?: { stop: DownloadPreparingDetail["stop"]; watched: boolean };
  /** 2026-12-01: this ad is one 15 s segment of the Download-complete pair; `next` is the second video, absent on the second itself */
  sequence?: { next: EligibleAd | null; nextRewardEvents?: boolean; index: number; total: number };
}

const REWARD_PLACEMENTS = new Set(["ai_video_save_reward", "hd_download_reward", "batch_download_reward"]);

/** 0243: the History viewer's placement — its own cadence, always the `history` page */
const HISTORY_STORY = "history_story";

interface Where {
  /** the content area, when the moment knows it better than the route does */
  page?: AdPageContext;
  /** false: the moment has its own cadence, so the format's between-ads gap is not applied */
  gap?: boolean;
}

function noSelfMoment(pathname: string): boolean {
  return pathname.startsWith("/advertise/create") || pathname.startsWith("/advertise/payment") || pathname.startsWith("/studio/ai/character-replace") || pathname.startsWith("/ai/character-replace/create");
}

export function SelfMoments() {
  const pathname = usePathname() ?? "/";
  const tab = useSearchParams()?.get("tab") ?? null;
  const [showing, setShowing] = useState<Showing | null>(null);
  const where = useRef({ pathname, tab });
  where.current = { pathname, tab };
  const busy = useRef(false);
  const lastMomentAt = useRef(0);
  const aiSaveAt = useRef(0);

  /** May a paid ad take this placement here, now? Its pool and slot, or null — synchronous, no request. */
  const eligible = useCallback((placement: string, at: Where = {}) => {
    const { pathname: p, tab: t } = where.current;
    if (noSelfMoment(p)) return null;
    const page = at.page ?? pageForPath(p, t);
    const payload = peekSelfAds();
    // 2026-12-10: Download complete and the HD / Batch unlocks share one pool — the Download reward video (lib/ads-platform/reward-bundle.ts)
    const { pool, source } = bundledPool(placement, (p) => poolFor(payload, p, page));
    if (!pool.ads.length || (at.gap !== false && !mayShowAgain(placement, pool.rules))) return null;
    /*
      The moment is a canonical slot too (lib/ads-platform/slot-registry.ts):
      the paid campaign takes it only when it leads the admin's order among the
      providers that can serve. When the network leads, the network's own
      trigger keeps the moment and this stays out of the way.
    */
    const slot = MOMENT_SLOTS.find((x) => x.paidPlacement === placement);
    if (slot) {
      const inv = peekAdInventory();
      // a reward gate's network side is the rewarded unit, not a zone: it can always try
      const network = slot.networkZone ? inv === null || mayServeSlot(inv, slot.networkZone) || inv.vast.length > 0 : slot.order.includes("network");
      if (resolveSlotProvider(providerOrder(slot, payload?.order), { frenzsave: true, network }) !== "frenzsave") return null;
    }
    return { pool, slot, page, source };
  }, []);

  /** Pick and claim. Returns what to show, or null — all synchronous. */
  const pick = useCallback((placement: string, moment: "download-complete" | "return" | null, at: Where = {}): Showing | null => {
    // never on top of another full-screen dialog (the referral promo, a sheet…) — the moment is simply skipped
    if (busy.current || anotherModalOpen()) return null;
    const e = eligible(placement, at);
    if (!e) return null;
    // Part 10: the ad whose image was fetched ahead, when it may still serve
    const ad = takeWarmed(placement, e.pool.ads, lastShownCr(placement)) ?? nextFromPool(placement, e.pool.ads);
    if (!ad) return null;
    if (moment) claimMoment(moment);
    return { ad, placement, page: e.page ?? "all_pages", reward: REWARD_PLACEMENTS.has(placement), rewardEvents: REWARD_EVENT_PLACEMENTS.has(e.source.get(ad.cr) ?? placement), slot: e.slot?.id };
  }, [eligible]);

  /** Part 10: choose this placement's next ad now and fetch its still image — once, from memory, never a video. */
  const warmFor = useCallback((placement: string, at: Where = {}) => {
    if (isWarmed(placement) || !mayWarm()) return;
    const e = eligible(placement, at);
    const ad = e ? nextFromPool(placement, e.pool.ads) : null;
    if (ad) warm(placement, ad);
  }, [eligible]);

  // Part 10: the moments this page can have, warmed when the browser is idle.
  // poolFor already leaves out a placement whose pages don't include this one.
  useEffect(() => {
    const run = () => {
      for (const placement of ["download_completed_interstitial", "hd_download_reward", "batch_download_reward", "ai_video_save_reward"]) warmFor(placement);
      // the History viewer's ad, on the History page (its page is `history`, which no route maps to)
      if (where.current.pathname === "/history") warmFor(HISTORY_STORY, { page: "history", gap: false });
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(run, { timeout: 4_000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(run, 2_000);
    return () => window.clearTimeout(t);
  }, [pathname, tab, warmFor]);

  const open = useCallback((s: Showing) => {
    busy.current = true;
    recordShown(s.placement, s.ad.cr);
    setShowing(s);
  }, []);

  // 0203: the HD / batch download reward gate asks first; a live campaign that leads the slot takes it
  useEffect(() => {
    const onGate = (e: Event) => {
      const req = (e as CustomEvent<PaidRewardRequest>).detail;
      if (!req || req.handled) return;
      const s = pick(req.placement, null);
      if (!s) return;
      req.handled = true;
      open({ ...s, gate: { text: req.placement === "hd_download_reward" ? "Watch to unlock your download." : "Watch to unlock your batch download.", onComplete: req.onComplete, onDismiss: req.onDismiss, done: false } });
    };
    window.addEventListener(PAID_REWARD_EVENT, onGate);
    return () => window.removeEventListener(PAID_REWARD_EVENT, onGate);
  }, [pick, open]);

  // 0243: the History viewer holds its advance after every 3 media and asks; a live campaign that leads the slot takes it
  useEffect(() => {
    const onStory = (e: Event) => {
      const req = (e as CustomEvent<HistoryStoryAdRequest>).detail;
      if (!req || req.handled) return;
      const s = pick(HISTORY_STORY, null, { page: "history", gap: false });
      if (!s) return;
      req.handled = true;
      open({ ...s, after: req.onDone });
    };
    window.addEventListener(HISTORY_STORY_AD_EVENT, onStory);
    return () => window.removeEventListener(HISTORY_STORY_AD_EVENT, onStory);
  }, [pick, open]);

  // AI video save → the sponsor video, beside the save
  useEffect(() => {
    const onSave = () => {
      const s = pick("ai_video_save_reward", "download-complete");
      if (!s) return;
      aiSaveAt.current = Date.now();
      open(s);
    };
    window.addEventListener(AI_VIDEO_SAVE_EVENT, onSave);
    return () => window.removeEventListener(AI_VIDEO_SAVE_EVENT, onSave);
  }, [pick, open]);

  /*
    🔴 The "download complete" interstitial plays WHILE THE FILE PREPARES, before it arrives (owner, 2026-11-27: "make
    the download complete ad on self ad play before download starts, not when it completes, so users don't exit before
    watching the ad … if the ad is stopped by network or exit, the download stops also"). The manager announces the
    preparing stage once per download; the ad covers the preparing card while the file keeps preparing and downloading
    underneath. Watched to its skip point (or its end) it has done its job. Closed before that, or its media failing
    mid-play, stops the download (`detail.stop`) — and its batch.
  */
  useEffect(() => {
    let cancelWait: (() => void) | null = null;
    const onCompleted = (e: Event) => {
      const detail = (e as CustomEvent<DownloadPreparingDetail>).detail;
      if (detail && detail.attempt !== 1) return;
      const now = Date.now();
      // the AI save already had its moment, and a batch is one moment
      if (now - aiSaveAt.current < 60_000 || now - lastMomentAt.current < SAME_MOMENT_MS) return;
      /*
        🔴 SHARED WITH WALLPAPERS (owner, 2026-10-31: "let free wallpapers download complete show the download complete
        self ad like how Download does, a full screen ad — it should be shared"). A wallpaper download runs through the
        same manager and sends the same completion, but /wallpapers is no ad "page" (pageForPath → null), so a campaign
        aimed at the Download page's completion never matched there. The moment is the same moment: on the wallpaper
        pages it is served as the Download page's. Pro / Business never get here (SelfAdsGate stops ad-free plans).
      */
      const onWallpapers = /^\/wallpapers(\/|$)/.test(where.current.pathname);
      const picked = pick("download_completed_interstitial", "download-complete", onWallpapers ? { page: "download" } : {});
      if (!picked) return;
      // the pair: a second, DIFFERENT video ad from the same pool, when the first is a video and one exists
      let sequence: Showing["sequence"];
      // 0334: a slideshow plays as a video does — 15 s — so it pairs like one
      const moving = (a: { mediaType: string }) => a.mediaType === "video" || a.mediaType === "slides";
      if (moving(picked.ad)) {
        const pool = eligible("download_completed_interstitial", onWallpapers ? { page: "download" } : {});
        const second = pool ? pickNextNoRepeat(pool.pool.ads.filter((a) => moving(a) && a.cr !== picked.ad.cr), picked.ad.cr) : null;
        if (second) sequence = { next: second, nextRewardEvents: REWARD_EVENT_PLACEMENTS.has(pool?.source.get(second.cr) ?? "download_completed_interstitial"), index: 0, total: 2 };
      }
      const withSequence: Showing = sequence ? { ...picked, sequence } : picked;
      const s: Showing = detail ? { ...withSequence, prep: { stop: detail.stop, watched: false } } : withSequence;
      lastMomentAt.current = now;
      if (!isPlayerOpen()) {
        open(s);
        return;
      }
      // the file is still waiting in the viewer — never cover "Save to device"
      busy.current = true;
      const done = () => {
        cancelWait?.();
        cancelWait = null;
        busy.current = false;
        open(s);
      };
      const offPlayer = onPlayerChange(() => {
        if (!isPlayerOpen()) done();
      });
      window.addEventListener(SAVED_TO_DEVICE_EVENT, done);
      cancelWait = () => {
        offPlayer();
        window.removeEventListener(SAVED_TO_DEVICE_EVENT, done);
      };
    };
    window.addEventListener(DOWNLOAD_PREPARING_EVENT, onCompleted);
    return () => {
      window.removeEventListener(DOWNLOAD_PREPARING_EVENT, onCompleted);
      cancelWait?.();
    };
  }, [pick, open]);

  // Back after ≥5 s away → the interstitial, within the admin's gap.
  // Off since 2026-10-14 (lib/monetization/return-interstitial.ts) — not even warmed.
  useEffect(() => {
    if (!RETURN_INTERSTITIAL_ENABLED) return;
    let hiddenAt: number | null = null;
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        // the return moment is only possible from here: warm its ad while the member is away
        warmFor("interstitial");
        return;
      }
      const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
      hiddenAt = null;
      if (away < AWAY_MS || isPlayerOpen()) return;
      const s = pick("interstitial", "return");
      if (s) open(s);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [pick, open, warmFor]);

  const showingRef = useRef<Showing | null>(null);
  showingRef.current = showing;
  const close = useCallback(() => {
    busy.current = false;
    // a gate closed before the end does not unlock — the reward flow shows its "not completed" state
    const g = showingRef.current?.gate;
    if (g && !g.done) {
      g.done = true;
      g.onDismiss();
    }
    // the preparing-stage ad left before it was watched → its download stops (2026-11-27)
    const p = showingRef.current?.prep;
    if (p && !p.watched) {
      p.watched = true;
      p.stop("ad_exited");
    }
    showingRef.current?.after?.();
    setShowing(null);
  }, []);
  /** its media failed mid-play — the network took it away → the download stops, and the ad closes */
  const interrupted = useCallback(() => {
    const p = showingRef.current?.prep;
    if (p && !p.watched) {
      p.watched = true;
      p.stop("ad_interrupted");
    }
    busy.current = false;
    showingRef.current?.after?.();
    setShowing(null);
  }, []);

  /** a segment is over: the second video starts at once, or — after the last — the ad closes (the download is safe then) */
  const advance = useCallback(() => {
    const cur = showingRef.current;
    if (!cur?.sequence) return;
    const next = cur.sequence.next;
    if (next) {
      recordShown(cur.placement, next.cr);
      setShowing({ ...cur, ad: next, rewardEvents: cur.sequence.nextRewardEvents ?? cur.rewardEvents, sequence: { next: null, index: cur.sequence.index + 1, total: cur.sequence.total } });
      return;
    }
    if (cur.prep) cur.prep.watched = true;
    busy.current = false;
    cur.after?.();
    setShowing(null);
  }, []);

  if (!showing) return null;
  return (
    <SelfInterstitial
      // a pair stays ONE dialog from the first ad to the second (the skip countdown carries on); a single ad is keyed by itself
      key={showing.sequence ? `${showing.placement}:pair` : showing.ad.cr}
      segment={showing.sequence ? { seconds: SEGMENT_SECONDS, onEnd: advance, index: showing.sequence.index, total: showing.sequence.total } : undefined}
      ad={showing.ad}
      placement={showing.placement}
      page={showing.page}
      reward={showing.reward}
      rewardEvents={showing.rewardEvents}
      rewardText={showing.gate?.text}
      onRewardComplete={
        showing.gate
          ? () => {
              const g = showing.gate!;
              if (g.done) return;
              g.done = true;
              g.onComplete();
            }
          : undefined
      }
      slot={showing.slot}
      swipeNext={showing.placement === HISTORY_STORY}
      // the preparing-stage ad: reaching its skip point is watching it; losing its media mid-play stops the download
      onWatched={
        showing.prep
          ? () => {
              if (showing.prep) showing.prep.watched = true;
            }
          : undefined
      }
      onInterrupted={showing.prep ? interrupted : undefined}
      onClose={close}
    />
  );
}
