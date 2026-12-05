import { createHash } from "node:crypto";

import { freeLimitsFor } from "@/lib/downloads/audience-limits-server";
import { batchItemCapFor, getBatchItemCaps } from "@/lib/downloads/batch-items-server";
import { getPlanLimits, getUserPlan } from "@/lib/monetization/plan";
import { limitRegion } from "@/lib/geo/limit-region";
import type { BillingPlan } from "@/lib/monetization/types";
import { guestPass } from "@/lib/downloads/guest-pass";
import { alreadyCounted, consumeDaily, countWeekly, guestStore, peekDaily, peekWeekly, withinRides } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { WORKER_SECRET } from "@/lib/worker";

/**
 * Per-plan daily download cap.
 *
 * Keyed by the signed-in user (so their plan's higher cap follows them across
 * devices) or by client IP for anonymous visitors (free tier). Internal
 * worker-proxied calls carry the worker secret and are skipped — the frontend
 * already counted them, so the worker must not double-count.
 */

/** True for internal worker-proxied calls (already metered by the frontend). */
export function isInternalWorkerCall(request: Request): boolean {
  return !!WORKER_SECRET && request.headers.get("x-worker-secret") === WORKER_SECRET;
}

/** The download manager makes at most 3 attempts (retry-policy MAX_ATTEMPTS); one ride of slack. */
export const MAX_RETRY_RIDES = 3;
/** A batch is at most 50 files (reward-sessions MAX_ITEMS.batch), each with retries. */
export const MAX_BATCH_RIDES = 100;

export interface DownloadQuota {
  allowed: boolean;
  used: number;
  limit: number;
  plan: BillingPlan;
  /** true when this request rode a unit already paid (the same link, batch or retry) — nothing new was charged */
  rode?: boolean;
  /** a guest past their one download of the day — the client opens the sign-in sheet (lib/downloads/guest-pass.ts) */
  signIn?: boolean;
  /** the WEEKLY cap refused it (owner 2026-12-01) — the message says week, not day */
  period?: "day" | "week";
  /** the refusal came from the PHONE's count, shared with another free account on it (owner 2026-12-01) */
  shared?: boolean;
  /** the user the request was charged to (for the limit-hit alert) */
  userId?: string | null;
}

/** One LINK is one download (owner, 2026-11-28): every file in it, every format and every retry rides on one unit. */
export const MAX_LINK_RIDES = 100;

/** The link a request is for, normalised so the same post counts once (no hash, no tracking query, no trailing slash). */
export function linkOf(subject: string | null | undefined): string | null {
  const raw = (subject ?? "").split("|")[0]?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|igsh|igshid|si|_r|_t|share|ref|mibextid|s)$/i.test(k) || k.startsWith("utm_")) u.searchParams.delete(k);
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return raw.toLowerCase();
  }
}

export async function checkDownloadQuota(
  request: Request,
  clientIp: string,
  /**
   * A stable id for the DOWNLOAD (not the request), sent by the client as `t=`.
   *
   * 🔴 Why this exists (owner, 2026-08-09: "all downloads are showing HTTP 429
   * and it affected all platform download"):
   *
   * This function spends a unit of the daily cap on every CALL. Auto-retry
   * shipped the same day and makes up to three calls per download, so a free
   * visitor's 30/day quietly became 10 — and once it ran out, every 429 was
   * itself retried, spending three more units per failure. The counter is keyed
   * by UTC day, so the runaway lasted until midnight.
   *
   * With the id, the first attempt of a download spends the unit and every
   * retry of that SAME download rides on it. The cap now means what it says: a
   * download costs one, however many attempts it takes to deliver.
   *
   * Only a SUCCESSFUL claim is remembered. An attempt that was refused because
   * the cap was already spent marks nothing, so a retry cannot smuggle itself
   * past the limit by reusing a rejected id.
   */
  downloadId?: string | null,
  /**
   * A stable id shared by every file of ONE batch, sent by the client as `b=`.
   *
   * 🔴 Why (owner, 2026-08-09: "multiple download should be recorded as one in
   * the free user daily limit for download but not the rest api request"):
   *
   * A story or a photo slideshow is many files but ONE thing the member asked
   * for. Charged per file, a 12-photo TikTok slideshow spent 12 of a free
   * visitor's 30 — and when the cap ran out mid-batch the remaining files came
   * back 429 while the earlier ones had already saved, which is the reported
   * "some failed in the multiple download".
   *
   * When present this REPLACES the per-download receipt, so the first file of a
   * batch pays and every sibling rides on it. It changes only the member-facing
   * quota; each file still makes its own request and does its own work.
   *
   * Same safety property as `downloadId`: a receipt is written only on a
   * SUCCESSFUL charge, so a batch that was refused cannot smuggle its siblings
   * through on an id that never paid.
   */
  batchId?: string | null,
  /**
   * WHAT is being downloaded (source URL + format + kind). Binds a per-download
   * receipt to it, so one paid id cannot be reused for a different file.
   */
  subject?: string | null,
  /**
   * The caller's identity when the route already established it — a
   * browser-direct call to the worker carries a verified access token, not a
   * cookie (lib/downloads/browser-direct.ts). `undefined` = read the cookie.
   */
  knownUserId?: string | null,
  /** The device's abuse-protection id (lib/security/device-signals.ts) — with the IP, the guest lock's key. */
  device?: string | null,
  /** The device's fingerprint — with the device id, the guest lock's key (never the network alone). */
  fingerprint?: string | null,
): Promise<DownloadQuota> {
  // Resolve the caller's identity from the session cookie (null = anonymous).
  // Skip the Supabase round-trip entirely when there's no auth cookie — the
  // common case on this anonymous-heavy endpoint.
  let userId: string | null = knownUserId ?? null;
  const hasAuthCookie = (request.headers.get("cookie") ?? "").includes("-auth-token");
  if (knownUserId === undefined && hasAuthCookie) {
    try {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      userId = user?.id ?? null;
    } catch {
      /* treat as anonymous */
    }
  }

  const plan = await getUserPlan(userId);
  /*
    Owner 2026-12-01: free limits by AUDIENCE and COUNTRY (admin → Download limits). A signed-in free member's daily cap
    and an anonymous visitor's units a day come from the audience rule (lib/downloads/audience-limits.ts), region first.
    Pro / Business keep their plan limits. Unchanged until the admin saves (the defaults are today's numbers).
  */
  const country = limitRegion(request.headers).country;
  const free = plan === "free" ? await freeLimitsFor({ signedIn: !!userId, country, userId, device: { id: device ?? null, fingerprint: fingerprint ?? null } }) : null;
  const planLimit = (await getPlanLimits())[plan].dailyDownloads;
  // anonymous: the per-IP counter stays a shared-network ceiling (never below the visitor's own allowance)
  const limit = free ? (userId ? free.downloads : Math.max(free.downloads, planLimit)) : planLimit;
  const key = userId ? `dl:u:${userId}` : `dl:ip:${clientIp}`;

  /*
    The unit of work being charged, most-inclusive first.

    A BATCH is one charge for all its files; otherwise a DOWNLOAD is one charge
    for all its retries. Preferring the batch id is what makes a 12-photo
    slideshow cost one instead of twelve.
  */
  /*
    🔴 COUNTED BY LINK (owner, 2026-11-28: "download should be counting by links — if a link has 20 medias it is still
    1"). Without a batch, the unit is the LINK: a 20-snap Story, a 12-photo slideshow, every quality of one video and
    every retry all ride on the first file's charge (bounded by MAX_LINK_RIDES). It used to be the per-file download id,
    so a 20-item link cost 20 of the day's downloads.
  */
  const link = linkOf(subject);
  const linkKey = link ? createHash("sha256").update(link).digest("base64url").slice(0, 22) : null;
  const bound = subject ? `:${createHash("sha256").update(subject).digest("base64url").slice(0, 16)}` : "";
  const receipt = batchId ? `${key}:b:${batchId}` : linkKey ? `${key}:l:${linkKey}` : downloadId ? `${key}:${downloadId}${bound}` : undefined;

  /*
    🔴 A GUEST GETS ONE LINK OR ONE BATCH A DAY, THEN SIGNS IN (owner, 2026-11-29: "after first download of the day, that
    device and IP must sign in to download, no reset for anonymous download"). Checked before any receipt, so nothing a
    guest's browser forgets — or never knew — can reopen it. lib/downloads/guest-pass.ts.
  */
  if (!userId) {
    const unit = batchId ? `b:${batchId}` : linkKey ? `l:${linkKey}` : downloadId ? `t:${downloadId}` : `s:${bound || "none"}`;
    const verdict = await guestPass(guestStore, { ip: clientIp, device: device ?? null, fingerprint: fingerprint ?? null, unit, link: linkKey, file: bound || downloadId || unit, allowance: free?.downloads });
    if (verdict === "sign-in") return { allowed: false, used: 0, limit, plan, signIn: true, userId: null };
  }

  // A retry — or a sibling of an already-paid batch — passes straight through.
  /*
    🔴 2026-10-06 (Railway egress spike): a receipt now allows a bounded number
    of rides — the retries one download really makes, or the files one batch
    really has. Past that the request is charged like any new download.
  */
  /*
    Batch limits (owner 2026-12-01): one batch carries at most this plan's items per download (Admin → Batch limits),
    plus room for their retries — past that, each further file is charged like a new download.
  */
  const itemCap = batchId ? batchItemCapFor(plan, await getBatchItemCaps()) : null;
  const batchRides = itemCap === null ? MAX_BATCH_RIDES : Math.min(MAX_BATCH_RIDES, itemCap * 2);
  if (receipt && (await alreadyCounted(receipt, batchId ? batchRides : linkKey ? MAX_LINK_RIDES : MAX_RETRY_RIDES))) {
    /*
      A link's OTHER files ride free; the SAME file only for its retries (MAX_RETRY_RIDES + the first) — one large
      Telegram post re-fetched dozens of times was the 2026-10-06 egress spike. Past that the file is charged again.
    */
    const sameFileOk = batchId || !linkKey || !bound ? true : await withinRides(`${receipt}${bound}`, MAX_RETRY_RIDES + 1);
    if (sameFileOk) return { allowed: true, used: 0, limit, plan, rode: true };
  }

  /*
    The WEEKLY cap (owner 2026-12-01: free users, per audience and per country — admin → Download limits). Checked
    BEFORE the day is charged, so a refusal never spends a daily unit; counted only once the day has accepted it. A
    retry or another file of a link already paid rode through above and is never counted again.
  */
  const weekly = free?.weeklyDownloads ?? null;
  /*
    🔴 ONE COUNT PER PHONE FOR FREE ACCOUNTS (owner 2026-12-01: "free users who reached the limit on an account and create
    another account with the same phone still share the same used limit"). A signed-in FREE member's downloads are also
    counted against the PHONE — its device id and its hardware fingerprint (which survives clearing the browser) — and
    a new download is refused when the account OR the phone has used today's (or this week's) allowance. A second
    account on the same phone therefore starts where the first stopped. Pro and Business never come here: `free` is
    null for them, so their counts stay their own, exactly as before.
  */
  const phoneKeys = free && userId ? phoneCounterKeys(device ?? null, fingerprint ?? null) : [];
  if (weekly !== null) {
    // 🔴 a guest never sees a daily or weekly limit — only "Sign in" (owner 2026-12-05, below)
    if ((await peekWeekly(key)) >= weekly) return userId ? { allowed: false, used: weekly, limit: weekly, plan, period: "week", userId } : { allowed: false, used: 0, limit, plan, signIn: true, userId: null };
    for (const pk of phoneKeys) if ((await peekWeekly(pk)) >= weekly) return { allowed: false, used: weekly, limit: weekly, plan, period: "week", shared: true, userId };
  }
  // limit 0 = no daily cap (consumeDaily's own rule) — the phone is then not checked either
  if (limit > 0) for (const pk of phoneKeys) if ((await peekDaily(pk)) >= limit) return { allowed: false, used: limit, limit, plan, period: "day", shared: true, userId };
  const r = await consumeDaily(key, limit, receipt);
  if (r.allowed) {
    if (weekly !== null) await countWeekly(key);
    // the phone's own count: incremented without a cap of its own (the checks above are what refuse)
    for (const pk of phoneKeys) {
      await consumeDaily(pk, Number.MAX_SAFE_INTEGER);
      if (weekly !== null) await countWeekly(pk);
    }
  }
  /*
    🔴 THE DAILY AND WEEKLY LIMITS ARE FOR SIGNED-IN MEMBERS ONLY (owner, 2026-12-05: "anonymous users should not see
    this you have reached free daily or weekly limit … only use sign in for anonymous users"). The per-network counters
    above still stop a guest, but a guest's refusal is always the sign-in answer, never a limit or an Upgrade to Pro.
  */
  if (!r.allowed && !userId) return { allowed: false, used: 0, limit, plan, signIn: true, userId: null };
  return { allowed: r.allowed, used: r.used, limit: r.limit, plan, period: "day", userId };
}

/** The phone's counter keys for a signed-in free member: its device id and its fingerprint (never the network). */
export function phoneCounterKeys(device: string | null, fingerprint: string | null): string[] {
  const keys: string[] = [];
  if (device) keys.push(`dl:phone:dev:${device}`);
  if (fingerprint) keys.push(`dl:phone:fp:${createHash("sha256").update(fingerprint).digest("base64url").slice(0, 24)}`);
  return keys;
}
