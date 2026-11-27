"use client";

import { useEffect } from "react";

import { momentClaimed } from "@/lib/ads-platform/moment-events";
import { DOWNLOAD_PREPARING_EVENT, type DownloadPreparingDetail } from "@/lib/downloads/completion-event";

/**
 * The skippable "download complete" video ad — now played WHILE THE FILE PREPARES, before it arrives.
 *
 * Owner, 2026-08-30: "download completed … should trigger a 5 to 15 sec skipable video ad."
 * Owner, 2026-11-27: "make the download complete ad play before download starts, not when it completes, so users don't
 * exit before watching the ad. All download complete ads should show before download start. It should show during the
 * preparing stage … the download should still prepare and download while the ad is playing; if the ad is stopped by
 * network or exit, the download stops also."
 *
 * ── The moment ────────────────────────────────────────────────────────────────
 * The download manager announces a download entering its preparing stage (`DOWNLOAD_PREPARING_EVENT`, once per download,
 * attempt 1). Every download path funnels through it — the downloader, History, wallpapers, posts, the batch panel — so
 * arming this once covers all of them. The full-screen ad covers the preparing card; the file keeps preparing and
 * downloading underneath. Pro / Business never get it (the shared ad gates).
 *
 * ── If the ad is cut short ────────────────────────────────────────────────────
 * An ad that STARTED and then lost its stream (`endedBy: "interrupted"`) stops the download (`detail.stop`) — the
 * download was the ad's bargain. An ad that never loads (no fill, blocked, too slow to start) costs nothing: the download
 * simply goes ahead, as it always has (a missing ad is never the visitor's fault).
 *
 * ── It costs a cold page load nothing ─────────────────────────────────────────
 * Mounted from `DeferredShell`, it imports one string. The config, the VAST request and the player stay behind a dynamic
 * `import()` until a download genuinely starts preparing. A batch announces N times; one ad still plays (the request's
 * busy phase and cooldown).
 */
export function VastDownloadCompleteTrigger() {
  // warm the modules and the config while the browser is idle (Safari has no idle callback: a late timeout instead)
  useEffect(() => {
    let cancelled = false;
    const warm = () => {
      if (cancelled) return;
      void import("./request")
        .then((m) => m.warmVastInterstitial())
        .catch(() => {
          /* The on-demand path still works — this is only a head start. */
        });
    };
    const ric = (window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    }).requestIdleCallback;
    const id = ric ? ric(warm, { timeout: 4000 }) : window.setTimeout(warm, 2500);
    return () => {
      cancelled = true;
      if (!ric) window.clearTimeout(id as number);
    };
  }, []);

  useEffect(() => {
    const onPreparing = (e: Event) => {
      const detail = (e as CustomEvent<DownloadPreparingDetail>).detail;
      // one ad per download — a resume or an automatic retry never earns a second
      if (detail && detail.attempt !== 1) return;
      void import("./request")
        // A paid campaign that took this moment (SelfMoments) is its one ad — checked after the import, so the paid
        // listener has always run by then whatever the listener order.
        .then(async (m) => {
          if (momentClaimed("download-complete")) return;
          const r = await m.requestVastInterstitial("download-complete");
          // the network took a playing ad away → the download it was paying for stops too
          if (r.endedBy === "interrupted") detail?.stop("ad_interrupted");
        })
        .catch(() => {
          /* an ad that cannot load its own module is not the visitor's problem — the download carries on */
        });
    };
    window.addEventListener(DOWNLOAD_PREPARING_EVENT, onPreparing);
    return () => window.removeEventListener(DOWNLOAD_PREPARING_EVENT, onPreparing);
  }, []);

  return null;
}
