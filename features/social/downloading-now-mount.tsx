"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";

import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";
import { DOWNLOAD_COMPLETED_EVENT } from "@/lib/downloads/completion-event";
import { downloadingNowHeld } from "@/lib/social/downloading-now-hold";

import type { DownloadingNowPerson } from "./downloading-now-prompt";

/**
 * When to ask (owner 2026-12-12): 10 seconds sharp after a download finishes — saved to the device or not, on any page —
 * a member sees "Chat and meet others downloading on Frenz at the moment". At most 3 times a day and
 * 5 times a week (this device). Guests never see it (a guest is only ever asked to sign in).
 *
 * Nothing runs until a download completes: then one timer; when it fires, one request for real people (no one = no
 * prompt, and nothing counted). The sheet's code and its picture load only then.
 */
export const STAY_MS = 10_000;
export const PER_DAY = 3;
export const PER_WEEK = 5;
const KEY = "frenz:downloading-now-shown";
const WEEK_MS = 7 * 86_400_000;

function shownTimes(): number[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((t): t is number => typeof t === "number") : [];
  } catch {
    return [];
  }
}

/** May it show now? 3 today (the device's calendar day) and 5 in the last 7 days. Pure: the test drives it. */
export function allowedToShow(times: number[], now: number): boolean {
  const week = times.filter((t) => now - t < WEEK_MS);
  const day = new Date(now).toDateString();
  const today = week.filter((t) => new Date(t).toDateString() === day);
  return today.length < PER_DAY && week.length < PER_WEEK;
}

function remember(now: number) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...shownTimes().filter((t) => now - t < WEEK_MS), now]));
  } catch {
    /* private mode: shown this time only */
  }
}

type Prompt = ComponentType<{ people: DownloadingNowPerson[]; onClose: () => void }>;

/**
 * Something full-screen is up — the History viewer (a native <dialog> or an aria-modal), an ad, another sheet. The
 * prompt waits for it to close and then opens; it never opens under one (owner 2026-12-12).
 */
function covered(): boolean {
  for (const d of document.querySelectorAll('[role="dialog"][aria-modal="true"], dialog[open]')) {
    if (d.getClientRects().length > 0) return true;
  }
  return false;
}

/**
 * Mounted on EVERY page (DeferredShell, owner 2026-12-12: it never showed — it lived only in the signed-in app shell,
 * so a download from Home or a downloader page, or a visit to History, never reached it). Weight: one window event and
 * the auth-cookie check; the people, the sheet and its picture load the moment a download completes, so at 10 s sharp
 * the sheet opens at once. Saving to the device is not needed, and leaving for History does not cancel it.
 */
export function DownloadingNowMount() {
  const [open, setOpen] = useState<{ Prompt: Prompt; people: DownloadingNowPerson[] } | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    let dead = false;
    let timer: number | undefined;
    let wait: number | undefined;
    const onCompleted = () => {
      if (busy.current || !hasAuthCookie() || !allowedToShow(shownTimes(), Date.now())) return;
      busy.current = true;
      const since = Date.now();
      const due = since + STAY_MS;
      // everything ready before the 10 s are up: the people, the sheet's code, the picture
      const ready = Promise.all([
        fetch("/api/social/downloading-now", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((j: { people?: DownloadingNowPerson[] } | null) => j?.people ?? [])
          .catch(() => [] as DownloadingNowPerson[]),
        import("./downloading-now-prompt").catch(() => null),
        new Promise<void>((res) => {
          const img = new Image();
          img.onload = img.onerror = () => res();
          img.src = "/brand/chat-pair-art.webp";
        }),
      ]);
      timer = window.setTimeout(async () => {
        const [people, m] = await ready;
        // truth rule: nobody real downloading = no prompt (and nothing counted)
        if (dead || !m || !people.length) {
          busy.current = false;
          return;
        }
        const show = () => {
          if (dead) return;
          // "Create your ad" was tapped on the ad (owner 2026-12-14): this prompt never opens — and is not counted
          if (downloadingNowHeld(since) || !allowedToShow(shownTimes(), Date.now())) {
            busy.current = false;
            return;
          }
          remember(Date.now());
          busy.current = false;
          setOpen({ Prompt: m.DownloadingNowPrompt, people });
        };
        if (!covered() && !document.hidden) return show();
        // the History viewer (or anything full-screen) is open: open the moment it closes, for up to 30 minutes
        const until = Date.now() + 30 * 60_000;
        wait = window.setInterval(() => {
          if (dead || Date.now() > until) {
            window.clearInterval(wait);
            busy.current = false;
            return;
          }
          if (!covered() && !document.hidden) {
            window.clearInterval(wait);
            show();
          }
        }, 250);
      }, Math.max(0, due - Date.now()));
    };
    window.addEventListener(DOWNLOAD_COMPLETED_EVENT, onCompleted);
    return () => {
      dead = true;
      window.removeEventListener(DOWNLOAD_COMPLETED_EVENT, onCompleted);
      window.clearTimeout(timer);
      window.clearInterval(wait);
    };
  }, []);

  if (!open) return null;
  const { Prompt, people } = open;
  return <Prompt people={people} onClose={() => setOpen(null)} />;
}
