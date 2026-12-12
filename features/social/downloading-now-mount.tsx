"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ComponentType } from "react";

import { onDownloadCompleted } from "@/features/downloads/manager";
import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";

import type { DownloadingNowPerson } from "./downloading-now-prompt";

/**
 * When to ask (owner 2026-12-12): a member who STAYS 10 seconds after a download finishes — still on the same page,
 * the tab still in front — sees "Chat and meet others downloading on Frenz at the moment". At most 3 times a day and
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

export function DownloadingNowMount() {
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const [open, setOpen] = useState<{ Prompt: Prompt; people: DownloadingNowPerson[] } | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    let dead = false;
    const off = onDownloadCompleted(() => {
      if (!hasAuthCookie() || !allowedToShow(shownTimes(), Date.now())) return;
      const where = pathRef.current;
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        // stayed: same page, tab in front
        if (dead || document.hidden || pathRef.current !== where || !allowedToShow(shownTimes(), Date.now())) return;
        const res = await fetch("/api/social/downloading-now", { cache: "no-store" }).catch(() => null);
        const j = (res?.ok ? await res.json().catch(() => null) : null) as { people?: DownloadingNowPerson[] } | null;
        const people = j?.people ?? [];
        // truth rule: nobody real downloading now = no prompt (and nothing counted)
        if (dead || !people.length) return;
        const m = await import("./downloading-now-prompt").catch(() => null);
        if (dead || !m) return;
        remember(Date.now());
        setOpen({ Prompt: m.DownloadingNowPrompt, people });
      }, STAY_MS);
    });
    return () => {
      dead = true;
      off();
      window.clearTimeout(timer);
    };
  }, []);

  if (!open) return null;
  const { Prompt, people } = open;
  return <Prompt people={people} onClose={() => setOpen(null)} />;
}
