"use client";

import { readEntitlements } from "@/features/auth/use-entitlements";
import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";
import { requestUpgradeSheet, type LimitPeriod } from "@/lib/monetization/upgrade-event";
import { utcWeekOf } from "@/lib/monetization/week";

/*
  ── A FREE MEMBER AT THEIR LIMIT SEES IT AT ONCE (owner 2026-12-01) ──────────────────────────────────────────────────
  "During a limit the download button still pressed and showed an ad for 3 seconds before the modal. It should show
  download limit reached immediately, after fetch or before fetch. The limit card is heavy and takes time to open — make
  it light and load it a few seconds after landing on accounts and devices with a limit, so it shows instantly."

  · A few seconds after landing, a SIGNED-IN member's device asks once (/api/downloads/limit — read-only, at most every
    few minutes) whether today's or this week's free limit is used up. Guests are known on the device already
    (lib/downloads/guest-gate.ts).
  · At the limit: the sheet's code and its Pro price are fetched in the background right then, and the limit is
    remembered for the day (or week).
  · From then on a link pasted, a Download tapped or a batch started opens the limit sheet INSTANTLY — before the link is
    fetched and before any ad. The download route still enforces on the server; this only answers sooner.
  · A refusal from the server (429) also marks it, so the next tap is instant too.
*/

const KEY = "frenz:limit-reached";
const CHECKED_KEY = "frenz:limit-checked-at";
const CHECK_EVERY_MS = 5 * 60_000;

interface Mark {
  period: LimitPeriod;
  /** the UTC day or week it belongs to — it lapses by itself when that is over */
  span: string;
}

const spanFor = (period: LimitPeriod, at = new Date()) => (period === "week" ? utcWeekOf(at) : at.toISOString().slice(0, 10));

let mark: Mark | null = null;
let loaded = false;

function read(): Mark | null {
  if (!loaded) {
    loaded = true;
    try {
      const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Mark | null;
      if (v && (v.period === "day" || v.period === "week") && typeof v.span === "string") mark = v;
    } catch {
      mark = null;
    }
  }
  if (mark && mark.span !== spanFor(mark.period)) mark = null; // a new day / week: free again
  return mark;
}

/** The free limit is used up (the server said so) — remembered for this day or week, and the sheet warmed. */
export function markLimitReached(period: LimitPeriod): void {
  mark = { period, span: spanFor(period) };
  loaded = true;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(mark));
  } catch {
    /* this view still knows */
  }
  warmLimitSheet();
}

/** Which limit is used up, if any (null = free to download). */
export function limitReached(): LimitPeriod | null {
  if (typeof window === "undefined" || !hasAuthCookie()) return null;
  /*
    🔴 A PAID PLAN IS NEVER HELD BY A FREE LIMIT (owner 2026-12-01: "make sure the free limit doesn't affect Pro or Business
    in any way"). A member who hit the free limit and then upgraded the same day had "limit reached" remembered on this
    device until midnight; the moment the plan is known to be Pro or Business, that memory is dropped.
  */
  const plan = readEntitlements()?.plan;
  if (plan && plan !== "free") {
    forget();
    return null;
  }
  return read()?.period ?? null;
}

function forget(): void {
  mark = null;
  loaded = true;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}

/** At the limit? Then open the limit sheet NOW and say so — the caller stops before any fetch or ad. */
export function limitSheetRequired(): boolean {
  const p = limitReached();
  if (!p) return false;
  requestUpgradeSheet(p);
  return true;
}

/** The sheet's code and its Pro price, fetched in the background so it opens instantly. */
export function warmLimitSheet(): void {
  void import("@/features/monetization/upgrade-pro-sheet").catch(() => undefined);
  void import("@/features/monetization/use-pro-offer").then((m) => m.warmProOffer()).catch(() => undefined);
}

/*
  🔴 HISTORY AT THE LIMIT (owner 2026-12-19): "free users shouldn't watch previous downloads in History when they reach
  the limit — watching doesn't count, but at the limit nothing in History plays; a hard warning to upgrade to Pro". The
  answer comes from the SERVER's counters (the account and the phone), asked once per page load whatever this tab
  remembers — so clearing the browser, a new tab or a second account on the phone never reopens History.
*/
let asked: Promise<LimitPeriod | null> | null = null;

/** The server's answer for this page load (the account's and the phone's counters). Null = free to play / download. */
export function serverLimit(): Promise<LimitPeriod | null> {
  if (typeof window === "undefined" || !hasAuthCookie()) return Promise.resolve(null);
  const plan = readEntitlements()?.plan;
  if (plan && plan !== "free") return Promise.resolve(null);
  asked ??= (async () => {
    // loaded here, not at the top: this file is in every page's shell and the landing's tool, and the device signals
    // are only needed for this one question (the 2-second cold-entry budget, lib/perf/budget.test.ts)
    const sig = await import("@/lib/security/device-signals").then((m) => m.deviceSignals()).catch(() => null);
    const q = new URLSearchParams();
    if (sig?.deviceId) q.set("d", sig.deviceId);
    if (sig?.fingerprint) q.set("f", sig.fingerprint);
    const res = await fetch(`/api/downloads/limit?${q}`, { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { limited?: boolean; period?: LimitPeriod } | null;
    if (j?.limited && (j.period === "day" || j.period === "week")) {
      markLimitReached(j.period);
      return j.period;
    }
    if (res?.ok) forget(); // the server says free: an old mark in this tab (a new day, an upgrade) is dropped
    return null;
  })().catch(() => null);
  return asked;
}

/** History's gate: at the limit → the hard Upgrade to Pro sheet (History wording) and true; the caller plays nothing. */
export async function historyLocked(): Promise<boolean> {
  const p = limitReached() ?? (await serverLimit());
  if (!p) return false;
  requestUpgradeSheet({ period: p, history: true });
  return true;
}

/** Ask the server once (a few seconds after landing): is this signed-in member at their limit? */
export async function checkLimitSoon(): Promise<void> {
  if (typeof window === "undefined" || !hasAuthCookie()) return;
  if (read()) return void warmLimitSheet();
  try {
    const last = Number(sessionStorage.getItem(CHECKED_KEY) ?? 0);
    if (Date.now() - last < CHECK_EVERY_MS) return;
    sessionStorage.setItem(CHECKED_KEY, String(Date.now()));
  } catch {
    /* ask anyway */
  }
  const res = await fetch("/api/downloads/limit", { cache: "no-store" }).catch(() => null);
  const j = (await res?.json().catch(() => null)) as { limited?: boolean; period?: LimitPeriod } | null;
  if (j?.limited && (j.period === "day" || j.period === "week")) markLimitReached(j.period);
}
