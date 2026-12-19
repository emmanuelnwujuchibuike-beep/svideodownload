import { createHash, randomBytes } from "node:crypto";

import { Redis } from "@upstash/redis";

import { safeNext } from "@/lib/auth/safe-next";

/**
 * Open the website from the app already signed in, on the exact page (owner, 2026-12-19: "any link to the website to
 * continue an action — add Frenz Coins, campaign top-up, subscribe — should open exactly that page with the user signed
 * in, never the sign-in page").
 *
 *   1. The app (signed in with its Bearer token) asks POST /api/v1/app/web-handoff for a page on this list.
 *   2. The server mints a random one-time token, keeps only its hash for HANDOFF_TTL_SECONDS, and answers a link:
 *      /auth/handoff?t=<token>.
 *   3. The app opens it in the browser. app/auth/handoff signs that browser in as the same member (a magic-link token
 *      made and checked on the server, never sent anywhere) and lands on the page.
 *
 * 🔴 Safety: a token works once (GETDEL), for two minutes, for one member and one page on the list below. A same-site
 * path only (safeNext). Pages where money is spent are never handed to the iPhone app (App Store 3.1.1 — no link to
 * buy elsewhere); the server refuses them, whatever the app sends. No Redis → no handoff (fails closed).
 */

export const HANDOFF_TTL_SECONDS = 120;

/** The pages the app may open signed in. `pays`: money is spent there, so never from the iPhone app. */
const PAGES: { test: RegExp; pays: boolean; label: string }[] = [
  { test: /^\/wallet\/deposit(\?amount=\d{1,6}(\.\d{1,2})?)?$/, pays: true, label: "Add Frenz Coins" },
  { test: /^\/advertise\/(campaigns|create)$/, pays: true, label: "Ad campaigns" },
  { test: /^\/ai\/usage$/, pays: true, label: "Frenz AI usage and credits" },
  { test: /^\/ai\/(text-to-video|image-to-video|text-to-audio|lip-sync)$/, pays: true, label: "Frenz AI tools" },
  // a creator's Exclusive tab, where Subscribe is
  { test: /^\/(u\/)?[A-Za-z0-9_.]{1,40}\?tab=sub$/, pays: true, label: "Subscribe" },
];

export type HandoffTarget = { path: string; pays: boolean };

/** The page a handoff may open for this app, or null. Anything not on the list, or a paying page for iPhone, is null. */
export function handoffTarget(raw: unknown, client: "ios" | "android" | "web"): HandoffTarget | null {
  if (typeof raw !== "string") return null;
  const path = safeNext(raw, "");
  if (!path || path !== raw) return null;
  const page = PAGES.find((p) => p.test.test(path));
  if (!page) return null;
  if (page.pays && client === "ios") return null;
  return { path, pays: page.pays };
}

/** Where tokens live. Injectable for tests; Upstash in production. */
export interface HandoffStore {
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  getdel(key: string): Promise<string | null>;
}

let defaultStore: HandoffStore | null | undefined;
function upstash(): HandoffStore | null {
  if (defaultStore !== undefined) return defaultStore;
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) return (defaultStore = null);
  const redis = Redis.fromEnv();
  defaultStore = {
    set: async (k, v, ttl) => void (await redis.set(k, v, { ex: ttl })),
    getdel: async (k) => {
      const v = await redis.getdel<string | Record<string, unknown>>(k);
      return v == null ? null : typeof v === "string" ? v : JSON.stringify(v);
    },
  };
  return defaultStore;
}

const keyOf = (token: string) => `handoff:${createHash("sha256").update(token).digest("hex")}`;

/** A one-time token for this member and page, or null when tokens can't be kept (no Redis). */
export async function mintHandoff(userId: string, path: string, store: HandoffStore | null = upstash()): Promise<string | null> {
  if (!store) return null;
  const token = randomBytes(32).toString("base64url");
  await store.set(keyOf(token), JSON.stringify({ u: userId, p: path }), HANDOFF_TTL_SECONDS);
  return token;
}

/** The member and page a token was made for — once. A second use, an expired or a made-up token is null. */
export async function redeemHandoff(token: unknown, store: HandoffStore | null = upstash()): Promise<{ userId: string; path: string } | null> {
  if (!store || typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const raw = await store.getdel(keyOf(token)).catch(() => null);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { u?: unknown; p?: unknown };
    // re-checked on the way out, so a stored value can never send a browser off-site
    const path = typeof v.p === "string" ? safeNext(v.p, "") : "";
    return typeof v.u === "string" && path ? { userId: v.u, path } : null;
  } catch {
    return null;
  }
}
