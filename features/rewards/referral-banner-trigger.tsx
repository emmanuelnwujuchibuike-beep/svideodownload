"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";

import { DOWNLOAD_COMPLETED_EVENT, DOWNLOAD_LIMIT_EVENT, DOWNLOAD_PREPARING_EVENT } from "@/lib/downloads/completion-event";
import { countCompleted, isSnoozed, markShown, readWeek, SNOOZE_KEY, WEEK_KEY } from "@/features/rewards/referral-daily";
import { sharedToday } from "@/features/rewards/referral-shared-today";
import { anotherModalOpen } from "@/lib/ui/modal-open";

const ReferralBanner = dynamic(() => import("@/features/rewards/referral-banner").then((m) => m.ReferralBanner), { ssr: false });

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  "SHARE YOUR LINK, EARN CREDITS" — after a download, from the 3rd on
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-10-07: "it should show as a modal on download complete on every
 * download, including anonymous, it should show after 3 downloads and can be
 * skipped, but it must be a banner that they will need to read … all ai,
 * wallpapers, media, audio, video download".
 *
 * Every one of those saves goes through the ONE download manager, which fires
 * `DOWNLOAD_COMPLETED_EVENT` — so one listener here covers them all, and this
 * file imports one string (the same weight rule as the download-complete ad,
 * mounted beside it in DeferredShell). The banner itself is code-split and
 * fetched only when it is about to show.
 *
 *  · counted per browser (localStorage) — guests included;
 *  · shown on the 3rd completed download and every one after;
 *  · a batch fires once per file — one banner per burst (a 20 s window);
 *  · never on top of the download-complete video ad: it waits until the ad
 *    has closed (up to 60 s), then shows.
 *
 * 2026-10-08 (owner: "it should show after Download completes and not save to
 * device, and when a user have copy the link once it should not show again to
 * that device or user for that day"):
 *  · on iPhone the manager's "completed" is the FETCH — the file is not the
 *    member's until they tap Save to device in the viewer, which is exactly
 *    when this used to pop up over that button. While the viewer is open it now
 *    waits for the real delivery: Save to device succeeding, or the viewer
 *    closing. Event-driven — no timer runs while it waits;
 *  · once the link was shared or copied today, nothing shows until tomorrow
 *    (referral-shared-today.ts).
 *
 * 2026-10-12 (owner: "show once a day to users or when a user has downloaded 4 times
 * that day", then "it should show on the first download of the day"): no longer every
 * download from the 3rd on. ONCE a day, on the first completed download of that day
 * (referral-daily.ts).
 *
 * 2026-10-15 (owner: "it shouldn't show when a Download finish, it should show during preparing
 * stage … not really intrusive"): it now rides DOWNLOAD_PREPARING_EVENT — the moment a download
 * enters its preparing stage — and is dropped if that download completes before it opened. The
 * "I understood, don't show this again this week" button snoozes it a week (SNOOZE_KEY); the
 * Skip and Escape do too since 2026-11-29 (owner: "earn credits show once a week when closed").
 */
/** A card still on screen after this long: give up for now — the next completed download tries again. */
const WAIT_MAX_MS = 3 * 60_000;

/** The download card or its minimised bubble is on screen (features/downloads/floating-progress.tsx data-download-card). */
export function downloadCardOnScreen(doc: Pick<Document, "querySelector"> = document): boolean {
  return !!doc.querySelector("[data-download-card]");
}

export function ReferralBannerTrigger() {
  const [show, setShowState] = useState(false);
  const close = useCallback(() => setShowState(false), []);
  // the week's one showing is spent only when the modal really opens
  const setShow = useCallback((v: boolean) => {
    if (v) {
      try {
        localStorage.setItem(WEEK_KEY, JSON.stringify(markShown(new Date())));
      } catch {
        /* no storage — nothing to remember */
      }
    }
    setShowState(v);
  }, []);
  useEffect(() => {
    let waitTimer: number | null = null;
    const cancel = () => {
      if (waitTimer !== null) window.clearTimeout(waitTimer);
      waitTimer = null;
    };
    // the network ad's dialog, or a paid campaign's (Ad Platform Part 5)
    // ANY full-screen dialog (an ad, a sheet) — never stack on it (lib/ui/modal-open.ts)
    const adOpen = () => anotherModalOpen();
    /*
      🔴 ONCE A WEEK, ON THE 3RD COMPLETED DOWNLOAD, NEVER WITH THE DOWNLOAD CARD (owner, 2026-11-29: "the earn credit
      shows once a week during the 3rd download completed and they shouldn't show at the time … they should never stack
      on top"). A completed download counts (referral-daily.ts); when it is due, the modal waits until the download card
      and its bubble have left the screen — and any ad or sheet has closed — then opens. Checked once a second while
      waiting, only while the tab is visible, for at most WAIT_MAX_MS; past that it is not spent and the next completed
      download tries again.
    */
    const onCompleted = () => {
      let due = false;
      try {
        if (isSnoozed(localStorage.getItem(SNOOZE_KEY), new Date())) return;
        const next = countCompleted(readWeek(localStorage.getItem(WEEK_KEY)), new Date());
        localStorage.setItem(WEEK_KEY, JSON.stringify(next.state));
        due = next.due;
      } catch {
        return; // no storage (private mode, sandboxed embed) — no counting, no banner
      }
      if (!due || waitTimer !== null || sharedToday()) return;
      const started = Date.now();
      const tryShow = () => {
        waitTimer = null;
        if (adOpen() || downloadCardOnScreen() || document.hidden) {
          if (Date.now() - started < WAIT_MAX_MS) waitTimer = window.setTimeout(tryShow, 1000);
          return;
        }
        if (sharedToday()) return;
        setShow(true);
      };
      waitTimer = window.setTimeout(tryShow, 1000);
    };
    // a new download's card is about to appear: never stack on it — a pending showing waits, an open one steps aside
    const onPreparing = () => setShowState(false);
    /*
      🔴 Never together with the daily-limit card (owner, 2026-11-29: "they shouldn't show together with the earn credit"):
      a download that stopped at the limit cancels a pending showing and closes an open one.
    */
    const onLimit = () => {
      cancel();
      setShowState(false);
    };
    window.addEventListener(DOWNLOAD_COMPLETED_EVENT, onCompleted);
    window.addEventListener(DOWNLOAD_PREPARING_EVENT, onPreparing);
    window.addEventListener(DOWNLOAD_LIMIT_EVENT, onLimit);
    return () => {
      window.removeEventListener(DOWNLOAD_LIMIT_EVENT, onLimit);
      window.removeEventListener(DOWNLOAD_PREPARING_EVENT, onPreparing);
      window.removeEventListener(DOWNLOAD_COMPLETED_EVENT, onCompleted);
      cancel();
    };
  }, [setShow]);
  return show ? <ReferralBanner onClose={close} /> : null;
}
