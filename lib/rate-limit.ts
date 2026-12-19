import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

import type { GuestStore } from "@/lib/downloads/guest-pass";

/**
 * Sliding-window rate limiter backed by Upstash Redis.
 *
 * If Upstash env vars are absent (e.g. local dev), we fall back to an
 * in-memory limiter so the app still runs — but production MUST configure
 * Upstash for the limit to be shared across serverless instances.
 */

const hasUpstash =
  !!process.env.UPSTASH_REDIS_REST_URL &&
  !!process.env.UPSTASH_REDIS_REST_TOKEN;

// Rate limiting is OPT-OUT: set RATE_LIMIT_ENABLED=false (or "0") for unlimited
// downloads with no per-user throttling. When enabled, per-window token counts
// are configurable so you can tune for your traffic profile.
const rateLimitEnabled = !["false", "0", "off"].includes(
  (process.env.RATE_LIMIT_ENABLED || "true").toLowerCase(),
);

const METADATA_TOKENS = Number(process.env.RATE_LIMIT_METADATA_PER_MIN || 60);
const DOWNLOAD_TOKENS = Number(process.env.RATE_LIMIT_DOWNLOAD_PER_MIN || 30);
const ASSISTANT_TOKENS = Number(process.env.RATE_LIMIT_ASSISTANT_PER_MIN || 15);
// Chat is rapid human back-and-forth, not AI-usage — much higher than assistantLimiter.
const MESSAGE_TOKENS = Number(process.env.RATE_LIMIT_MESSAGE_PER_MIN || 30);

type LimitResult = { success: boolean; remaining: number; reset: number };

export interface Limiter {
  limit(identifier: string): Promise<LimitResult>;
}

/** Always-allow limiter used when rate limiting is disabled ("unlimited"). */
const noopLimiter: Limiter = {
  async limit() {
    return { success: true, remaining: Number.MAX_SAFE_INTEGER, reset: 0 };
  },
};

function createUpstashLimiter(tokens: number, window: `${number} ${"s" | "m" | "h"}`): Limiter {
  const redis = Redis.fromEnv();
  const rl = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(tokens, window),
    prefix: "svd:rl",
    /*
      🔴 Analytics OFF (2026-08-30). It writes an EXTRA Redis command per
      request purely for dashboard counters — on the free tier that is a
      meaningful share of the request budget being spent on telemetry nobody
      reads, and the budget running out is what caused the outage below.
    */
    analytics: false,
  });

  /*
    🔴 A LIMITER OUTAGE MUST NOT TAKE THE PRODUCT DOWN (owner, 2026-08-30:
    "download needs to be back online").

    Upstash hit its monthly request cap. `rl.limit()` then REJECTS, and every
    caller does a bare `await metadataLimiter.limit(id)` with no try/catch — so
    the rejection propagated out of the route handler and Next answered 500 with
    an empty body. Verified against production: `/api/metadata` returned 500 for
    every input including malformed JSON, i.e. it was crashing before it had
    even parsed the request. Downloads were completely offline, sitewide, and
    nothing in the UI could explain it — the user saw "Network error. Please
    check your connection."

    Falling back to the in-memory limiter is the right failure direction and not
    merely "fail open": the process still enforces the same per-minute ceiling,
    it just does so per instance instead of globally. A burst spread across
    serverless instances could exceed the true limit, which is a far smaller
    problem than the entire download flow returning 500.

    This is the same lesson as the empty `CRON_SECRET` and the swallowed Resend
    rejection: infrastructure that fails must degrade visibly, not take a
    product feature with it.
  */
  const fallback = createMemoryLimiter(tokens, windowMs(window));
  let warned = false;

  return {
    async limit(id) {
      try {
        const r = await rl.limit(id);
        return { success: r.success, remaining: r.remaining, reset: r.reset };
      } catch (err) {
        // Once per instance — a quota outage would otherwise log per request,
        // which on a busy site is its own incident.
        if (!warned) {
          warned = true;
          console.error("[rate-limit] Upstash unavailable, using in-memory fallback:", err);
        }
        return fallback.limit(id);
      }
    },
  };
}

/** `"1 m"` → 60000. Keeps the fallback's window identical to the real one. */
function windowMs(window: `${number} ${"s" | "m" | "h"}`): number {
  const [n, unit] = window.split(" ") as [string, "s" | "m" | "h"];
  const mult = unit === "s" ? 1000 : unit === "m" ? 60_000 : 3_600_000;
  return Number(n) * mult;
}

/** Minimal in-memory limiter for local development only. */
function createMemoryLimiter(tokens: number, windowMs: number): Limiter {
  const hits = new Map<string, number[]>();
  return {
    async limit(id) {
      const now = Date.now();
      const windowStart = now - windowMs;
      const timestamps = (hits.get(id) || []).filter((t) => t > windowStart);
      timestamps.push(now);
      hits.set(id, timestamps);
      const remaining = Math.max(0, tokens - timestamps.length);
      return {
        success: timestamps.length <= tokens,
        remaining,
        reset: now + windowMs,
      };
    },
  };
}

function buildLimiter(tokens: number): Limiter {
  if (!rateLimitEnabled) return noopLimiter;
  return hasUpstash
    ? createUpstashLimiter(tokens, "1 m")
    : createMemoryLimiter(tokens, 60_000);
}

/** A limiter over a longer window than a minute (Create Post, 2026-11-06). */
function buildWindowLimiter(tokens: number, window: `${number} ${"s" | "m" | "h"}`): Limiter {
  if (!rateLimitEnabled) return noopLimiter;
  return hasUpstash ? createUpstashLimiter(tokens, window) : createMemoryLimiter(tokens, windowMs(window));
}

/** Create Post (owner brief 4.7): 50 posts a day and 100 photos or videos added an hour, per member. */
export const composePostLimiter: Limiter = buildWindowLimiter(Number(process.env.RATE_LIMIT_POSTS_PER_DAY || 50), "24 h");
export const composeMediaLimiter: Limiter = buildWindowLimiter(Number(process.env.RATE_LIMIT_POST_MEDIA_PER_HOUR || 100), "1 h");
/** Autosave and search: generous, only there to stop a runaway loop. */
export const composeLimiter: Limiter = buildLimiter(Number(process.env.RATE_LIMIT_COMPOSE_PER_MIN || 120));

export const metadataLimiter: Limiter = buildLimiter(METADATA_TOKENS);
export const downloadLimiter: Limiter = buildLimiter(DOWNLOAD_TOKENS);
export const assistantLimiter: Limiter = buildLimiter(ASSISTANT_TOKENS);
export const messageLimiter: Limiter = buildLimiter(MESSAGE_TOKENS);
// Sign-in codes: strict — every request sends a real email, and brute-force
// resistance matters more than convenience here.
export const otpLimiter: Limiter = buildLimiter(Number(process.env.RATE_LIMIT_OTP_PER_MIN || 4));
// The app's signed-in links to the website (lib/auth/web-handoff.ts): a few a minute is plenty for a person.
export const handoffLimiter: Limiter = buildLimiter(Number(process.env.RATE_LIMIT_HANDOFF_PER_MIN || 10));
// Frenz Exclusive Part 2: /sub/return asks Paystack about a payment with no session
// (the payer usually comes back signed out). Keyed per IP and per reference by the page.
export const subVerifyLimiter: Limiter = buildLimiter(Number(process.env.RATE_LIMIT_SUB_VERIFY_PER_MIN || 12));
// 0351 digital code store: purchases per member per minute, and order status / code reveals per member per minute.
export const storeOrderLimiter: Limiter = buildLimiter(Number(process.env.RATE_LIMIT_STORE_ORDER_PER_MIN || 6));
export const storeReadLimiter: Limiter = buildLimiter(Number(process.env.RATE_LIMIT_STORE_READ_PER_MIN || 60));
// Tracking pixels fire often but must resist fake-click floods.
export const trackLimiter: Limiter = buildLimiter(
  Number(process.env.RATE_LIMIT_TRACK_PER_MIN || 120),
);

// Part 11a — account security. All strict: brute-force resistance matters
// far more than convenience for PIN/recovery-code/passkey verification.
export const securityEventLimiter: Limiter = buildLimiter(
  Number(process.env.RATE_LIMIT_SECURITY_EVENT_PER_MIN || 20),
);
export const recoveryCodeLimiter: Limiter = buildLimiter(
  Number(process.env.RATE_LIMIT_RECOVERY_CODE_PER_MIN || 5),
);
export const pinLimiter: Limiter = buildLimiter(Number(process.env.RATE_LIMIT_PIN_PER_MIN || 8));
export const passkeyLimiter: Limiter = buildLimiter(
  Number(process.env.RATE_LIMIT_PASSKEY_PER_MIN || 10),
);
export const deviceLimiter: Limiter = buildLimiter(
  Number(process.env.RATE_LIMIT_DEVICE_PER_MIN || 20),
);

// Feature 15 Part 6 — dedicated share limiter. Previously `/api/posts/[id]/share`
// borrowed assistantLimiter (semantically an AI-usage bound, not a sharing one)
// and `/api/reshare` had no limiter at all. One shared bound for both actions —
// same order of magnitude as assistantLimiter, tuned for "a person sharing a
// few things a minute," not a blast tool (share itself is already capped at 10
// recipients per call; this bounds how often that call can be made).
export const shareLimiter: Limiter = buildLimiter(Number(process.env.RATE_LIMIT_SHARE_PER_MIN || 20));

// Feature 19 Part 5 — contact matching. A member's whole address book is a few
// batches of 500, so 10 calls a minute is generous for a person and useless for
// a scraper. The real cap (2,000 hashes a day) is counted in the database
// (migration 0220), so a Redis outage cannot lift it.
export const contactMatchLimiter: Limiter = buildLimiter(Number(process.env.RATE_LIMIT_CONTACT_MATCH_PER_MIN || 10));

// Reward-gated downloads (HD/batch unlock). Starting a session is cheap to spam
// (no ad shown yet), so it gets the tighter bound; completing one is rarer and
// already gated behind actually watching something.
export const rewardStartLimiter: Limiter = buildLimiter(
  Number(process.env.RATE_LIMIT_REWARD_START_PER_MIN || 20),
);
export const rewardCompleteLimiter: Limiter = buildLimiter(
  Number(process.env.RATE_LIMIT_REWARD_COMPLETE_PER_MIN || 20),
);

/*
  Frenz AI jobs (2026-09-07, Part 2). Two bounds, because the two actions cost
  wildly different things:

  - CREATE spends the owner's money at a provider and is the one an abuser
    would hammer. Tight, and tighter than the daily cap it sits in front of —
    a member with three jobs a day has no legitimate reason to submit six in a
    minute, and the limiter refuses the burst before Postgres is asked to.
  - READ is a phone polling a job's status while it waits, which is normal and
    frequent. Looser by an order of magnitude.

  These sit in front of the daily allowance rather than replacing it: the
  limiter is per minute and fails open (see above), the allowance is per day and
  fails closed (lib/ai/usage.ts). Neither is a substitute for the other.
*/
export const aiJobCreateLimiter: Limiter = buildLimiter(
  Number(process.env.RATE_LIMIT_AI_JOB_CREATE_PER_MIN || 6),
);
export const aiJobReadLimiter: Limiter = buildLimiter(
  Number(process.env.RATE_LIMIT_AI_JOB_READ_PER_MIN || 60),
);
/**
 * 2026-10-07: the advertiser application (lib/ads-platform/advertiser-server)
 * — draft checkpoints, upload tickets, upload checks and submissions. A whole
 * application is about five calls, so thirty a minute is generous for a person
 * and a ceiling for a script farming upload tickets.
 */
/**
 * 2026-10-15: whole-page translation (app/api/i18n/translate). A page asks a few times as it
 * renders and as content loads in; repeats are served from the shared cache before the model.
 */
export const translateLimiter: Limiter = buildLimiter(Number(process.env.RATE_LIMIT_TRANSLATE_PER_MIN || 40));
export const adApplicationLimiter: Limiter = buildLimiter(
  Number(process.env.RATE_LIMIT_AD_APPLICATION_PER_MIN || 30),
);
/**
 * 2026-09-20: the media preflight (lib/ai/preflight) — a worker run of ten
 * seconds and, in the ambiguous band, a vision model. Per HOUR, per member,
 * so the analysis cannot be farmed (brief §14); a refresh of the same files
 * is answered from the stored record and never reaches this.
 */
export const aiPreflightLimiter: Limiter = rateLimitEnabled
  ? hasUpstash
    ? createUpstashLimiter(Number(process.env.RATE_LIMIT_AI_PREFLIGHT_PER_HOUR || 30), "1 h")
    : createMemoryLimiter(Number(process.env.RATE_LIMIT_AI_PREFLIGHT_PER_HOUR || 30), 60 * 60_000)
  : noopLimiter;

/**
 * Per-day counter for enforcing daily caps (downloads per plan). Uses a single
 * Redis INCR keyed by UTC day so the cap is shared across serverless instances.
 *
 * Fail-open: if rate limiting is disabled or Upstash isn't configured (local
 * dev), it always allows — same philosophy as the windowed limiters, so a
 * missing Redis never hard-blocks real users. Production must configure Upstash
 * for the daily cap to actually bite.
 */
const dailyRedis = rateLimitEnabled && hasUpstash ? Redis.fromEnv() : null;

export interface DailyResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
}

/**
 * Today's count for a daily key, WITHOUT spending anything.
 *
 * For interfaces that want to say "3 left today" before someone commits to an
 * action. Reading an allowance must never consume it — a page that charged a
 * download just by rendering would be the same class of bug as the runaway
 * counter this module is recovering from.
 */
export async function peekDaily(key: string): Promise<number> {
  if (!dailyRedis) return 0;
  try {
    const day = new Date().toISOString().slice(0, 10);
    const v = await dailyRedis.get<number | string>(`svd:daily2:${day}:${key}`);
    const n = typeof v === "string" ? Number.parseInt(v, 10) : v;
    return Number.isFinite(n) && n ? Number(n) : 0;
  } catch {
    return 0;
  }
}

/**
 * Has this exact unit of work already been counted against a daily cap?
 *
 * The companion to `consumeDaily`'s `receiptKey`. A retry asks this first and,
 * on a hit, spends nothing — see the note in `checkDownloadQuota` for why that
 * matters: without it, an automatic retry silently multiplies what a person's
 * daily allowance costs them.
 *
 * Fail-open, like everything else here. If Redis is unreachable the answer is
 * "no receipt", the caller falls through to `consumeDaily`, and that fails open
 * too — a broken counter must never be what stops a download.
 */
export async function alreadyCounted(receiptKey: string, maxRides = Number.POSITIVE_INFINITY): Promise<boolean> {
  if (!dailyRedis) return false;
  try {
    if ((await dailyRedis.exists(`svd:receipt:${receiptKey}`)) !== 1) return false;
    if (!Number.isFinite(maxRides)) return true;
    /*
      🔴 A RECEIPT IS A FEW FREE RIDES, NOT A SEASON TICKET (2026-10-06).
      Production, 3 hours: 1,049 anonymous Telegram downloads, single posts
      fetched up to 76 times, Railway egress $7 in 2 hours. A receipt used to
      let EVERY later request with the same id through uncharged for six hours,
      so one paid unit could be replayed without end. Each ride is now counted;
      past `maxRides` the request is charged like a new download.
    */
    const rides = await dailyRedis.incr(`svd:rides:${receiptKey}`);
    if (rides === 1) await dailyRedis.expire(`svd:rides:${receiptKey}`, 60 * 60 * 6);
    return rides <= maxRides;
  } catch {
    return false;
  }
}

/**
 * Counts one more ride of `key` and answers whether it is still within `maxRides` (6 h window). Used for a link's
 * SAME file (owner, 2026-11-28 — a link is one download, but one file re-fetched again and again is not: the
 * 2026-10-06 egress spike was single Telegram posts fetched up to 76 times). Fail-open like the rest of this file.
 */
export async function withinRides(key: string, maxRides: number): Promise<boolean> {
  if (!dailyRedis) return true;
  try {
    const rides = await dailyRedis.incr(`svd:rides:${key}`);
    if (rides === 1) await dailyRedis.expire(`svd:rides:${key}`, 60 * 60 * 6);
    return rides <= maxRides;
  } catch {
    return true;
  }
}

/**
 * True the FIRST time `key` is seen within `ttlSeconds` (one SET NX). Used so a
 * download's retries and fallbacks — the same client id reaching the worker and
 * then Vercel — are written to the activity log once, not once per attempt.
 * Fail-open: no Redis, or Redis down, answers "first" — a duplicate row is
 * better than a lost one.
 */
export async function firstSighting(key: string, ttlSeconds: number): Promise<boolean> {
  if (!dailyRedis) return true;
  try {
    return (await dailyRedis.set(`svd:once:${key}`, 1, { nx: true, ex: ttlSeconds })) === "OK";
  } catch {
    return true;
  }
}

export async function consumeDaily(
  key: string,
  limit: number,
  /**
   * When given, a receipt is written on a SUCCESSFUL charge so the same unit of
   * work can be recognised later and not charged twice. Deliberately not
   * written when the charge is refused — otherwise a retry could ride a receipt
   * it never paid for and slip past the cap.
   */
  receiptKey?: string,
): Promise<DailyResult> {
  if (!dailyRedis || limit <= 0) {
    return { allowed: true, used: 0, limit, remaining: limit };
  }
  try {
    const day = new Date().toISOString().slice(0, 10); // UTC date
    /*
      🔴 `daily2`, not `daily` (2026-08-09).

      The counters under the old prefix are KNOWN CORRUPT. For part of a day,
      auto-retry spent up to three units per download and then retried the
      resulting 429s, spending three more per failure — so the recorded tallies
      bear no relation to what anyone actually downloaded, and they are keyed by
      UTC day, meaning everyone affected stayed locked out until midnight.

      Renaming the namespace discards them at deploy time and starts every
      visitor from zero. That is the right remedy specifically because the
      inflation was OUR fault: leaving people to serve out a lockout earned by
      our bug would be charging them for it. The old keys expire on their own
      26-hour TTL.
    */
    const rk = `svd:daily2:${day}:${key}`;
    const used = await dailyRedis.incr(rk);
    if (used === 1) {
      // Expire ~26h after first hit so the bucket self-cleans the next UTC day.
      await dailyRedis.expire(rk, 60 * 60 * 26);
    }
    const allowed = used <= limit;
    if (allowed && receiptKey) {
      // Six hours: comfortably longer than any download plus its retries, far
      // shorter than the daily bucket, so receipts never outlive their purpose.
      await dailyRedis.set(`svd:receipt:${receiptKey}`, 1, { ex: 60 * 60 * 6 });
    }
    return { allowed, used, limit, remaining: Math.max(0, limit - used) };
  } catch {
    // Never block a download because the counter backend hiccupped.
    return { allowed: true, used: 0, limit, remaining: limit };
  }
}

/**
 * The same daily bucket, charged in WEIGHTED UNITS rather than one per call.
 *
 * Added for Frenz AI (2026-09-07), whose tools are not equal: reading four
 * stills off a clip is several times the work of rewriting a caption. Charging
 * both as "one use" would let the expensive one hide inside every usage number
 * and every bill, so the allowance is credits and each tool declares its cost
 * (lib/ai/tools.ts).
 *
 * 🔴 A SIBLING OF `consumeDaily`, NOT A REWRITE OF IT. That function is what
 * every download on the site is metered by; widening its signature to serve a
 * new feature would put the whole download path on the same blast radius as an
 * AI experiment. Same namespace, same 26-hour TTL, same fail-open — different
 * increment.
 *
 * Fails OPEN on any backend trouble, exactly like its sibling: a counter that
 * cannot be read must never be what refuses a member something they are
 * entitled to.
 */
export async function consumeDailyUnits(
  key: string,
  limit: number,
  units: number,
): Promise<DailyResult> {
  const cost = Math.max(1, Math.round(units));
  if (!dailyRedis || limit <= 0) {
    return { allowed: true, used: 0, limit, remaining: limit };
  }
  try {
    const day = new Date().toISOString().slice(0, 10); // UTC day, as above
    const rk = `svd:daily2:${day}:${key}`;
    const used = await dailyRedis.incrby(rk, cost);
    // Only the FIRST charge of the day arms the expiry — re-arming it on every
    // call would slide the window forward and make the bucket immortal for a
    // heavy user.
    if (used === cost) await dailyRedis.expire(rk, 60 * 60 * 26);
    return { allowed: used <= limit, used, limit, remaining: Math.max(0, limit - used) };
  } catch {
    return { allowed: true, used: 0, limit, remaining: limit };
  }
}

/**
 * A generic short-lived counter, for behaviour a table cannot remember.
 *
 * Added for repost repeat-detection: a repost row is DELETED on undo, so
 * "reposted and removed this four times" leaves no trace in Postgres to count.
 * Writing an audit table for it would keep a permanent record of something a
 * member deliberately undid, which is worse than not detecting it — so the
 * count lives in Redis with a TTL and disappears on its own.
 *
 * Fails to 0 (= "no history"), like everything else here. A missing Redis must
 * never be what refuses a legitimate action.
 */
export async function bumpEphemeralCount(key: string, ttlSeconds: number): Promise<number> {
  if (!dailyRedis) return 0;
  try {
    const rk = `svd:count:${key}`;
    const n = await dailyRedis.incr(rk);
    if (n === 1) await dailyRedis.expire(rk, ttlSeconds);
    return n;
  } catch {
    return 0;
  }
}

/** Read a short-lived counter without spending anything. */
export async function peekEphemeralCount(key: string): Promise<number> {
  if (!dailyRedis) return 0;
  try {
    const v = await dailyRedis.get<number | string>(`svd:count:${key}`);
    const n = typeof v === "string" ? Number.parseInt(v, 10) : v;
    return Number.isFinite(n) && n ? Number(n) : 0;
  } catch {
    return 0;
  }
}

/** Derives a best-effort client identifier from request headers. */
export function clientId(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return headers.get("x-real-ip") || "anonymous";
}

/*
  ── ONCE IN A SHORT WINDOW (2026-10-19, owner: "see why login otp emails send twice") ──
  `claimOnce(key, seconds)` is true for the FIRST caller of a key in the window and false for any repeat.
  The sign-in code route uses it so a double submit (a double tap, the keyboard's Go plus a tap) sends ONE
  email — and, more importantly, does not mint a second code that silently invalidates the first one the
  member is about to type. Upstash SET NX EX in production (shared across instances), memory locally. Fails
  OPEN: a Redis error must never stop a sign-in.
*/
const onceMemory = new Map<string, number>();
const onceRedis = hasUpstash ? Redis.fromEnv() : null;

export async function claimOnce(key: string, seconds: number): Promise<boolean> {
  if (onceRedis) {
    try {
      const r = await onceRedis.set(`svd:once:${key}`, 1, { nx: true, ex: seconds });
      return r === "OK";
    } catch {
      return true;
    }
  }
  const now = Date.now();
  const until = onceMemory.get(key);
  if (until && until > now) return false;
  onceMemory.set(key, now + seconds * 1000);
  return true;
}

/**
 * The guest-download lock's store (lib/downloads/guest-pass.ts) — the daily counters' Redis, so it is off exactly when
 * they are (no Upstash / rate limiting disabled ⇒ null ⇒ the lock fails open, like everything here).
 */
export const guestStore: GuestStore | null = dailyRedis
  ? {
      async claim(key, value, ttlSeconds) {
        const r = await dailyRedis.set(key, value, { nx: true, ex: ttlSeconds });
        return r === "OK" ? value : await dailyRedis.get<string>(key);
      },
      async add(key, member, ttlSeconds) {
        const n = await dailyRedis.sadd(key, member);
        if (n === 1) await dailyRedis.expire(key, ttlSeconds);
        return n;
      },
      async has(key, member) {
        return (await dailyRedis.sismember(key, member)) === 1;
      },
      async count(key) {
        return await dailyRedis.scard(key);
      },
    }
  : null;

/* ── WEEKLY download caps (owner 2026-12-01: "make a weekly limit for free users", per audience and per country) ── */

export { utcWeekOf } from "@/lib/monetization/week";
import { utcWeekOf } from "@/lib/monetization/week";

/** Downloads already counted this UTC week for a key (0 when the counter is unavailable — fail open, like the day). */
export async function peekWeekly(key: string): Promise<number> {
  if (!dailyRedis) return 0;
  try {
    return Number((await dailyRedis.get(`svd:weekly:${utcWeekOf()}:${key}`)) ?? 0) || 0;
  } catch {
    return 0;
  }
}

/** Count one download in this UTC week (called only after the day's counter accepted it). Expires after 8 days. */
export async function countWeekly(key: string): Promise<number> {
  if (!dailyRedis) return 0;
  try {
    const rk = `svd:weekly:${utcWeekOf()}:${key}`;
    const used = await dailyRedis.incr(rk);
    if (used === 1) await dailyRedis.expire(rk, 60 * 60 * 24 * 8);
    return used;
  } catch {
    return 0;
  }
}
