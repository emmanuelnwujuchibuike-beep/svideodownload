import { createHash } from "node:crypto";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  ONE GUEST DOWNLOAD A DAY, THEN SIGN IN — ENFORCED ON THE SERVER (owner, 2026-11-29)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * "I noticed someone downloaded more than 20 Snapchat posts anonymous, while the limit is 20 and is meant to sign in
 * after the first … I told you after first download of the day, that device and IP must sign in to download, no reset
 * for anonymous download."
 *
 * The sign-in prompt (lib/downloads/guest-gate.ts) lives in the browser: clearing site data, a private tab, or several
 * files started before the first one FINISHED all got past it. This is the lock. A caller without an account gets ONE
 * unit per UTC day — one link (every file in it) or one batch — with at most GUEST_MAX_FILES files, and the unit is
 * bound to their DEVICE — its id and its fingerprint, never a shared network (guestKeys). Anything else that day answers SIGN_IN_REQUIRED, which the
 * client turns into the same sign-in sheet.
 *
 * What still passes inside the unit: the other files of that link or batch, their retries, and opening those same
 * links again (History plays a saved item by re-fetching its link). Members never reach this (their plan's cap only).
 *
 * The store is injected so the rule is tested without Redis; production uses Upstash (lib/rate-limit.ts guestStore).
 * Like every limiter here it FAILS OPEN — a Redis outage must not stop downloads.
 */

/** A free batch holds at most 20 items (features/downloader/preview-card.tsx FREE_BATCH_SELECT_LIMIT). */
export const GUEST_MAX_FILES = 20;

/** Kept a little past a day so the UTC-day key outlives the day. */
const TTL_SECONDS = 60 * 60 * 26;

export interface GuestStore {
  /** SET key value NX EX ttl → the value now stored (ours, or the one that was there). */
  claim(key: string, value: string, ttlSeconds: number): Promise<string | null>;
  /** SADD key member (+ EXPIRE) → 1 when newly added, 0 when already there. */
  add(key: string, member: string, ttlSeconds: number): Promise<number>;
  has(key: string, member: string): Promise<boolean>;
  count(key: string): Promise<number>;
}

export interface GuestRequest {
  /** The trusted network address. */
  ip: string;
  /** The device's abuse-protection id (lib/security/device-signals.ts), when the client sent one. */
  device: string | null;
  /** The device's fingerprint (same file) — traits that survive clearing site data. */
  fingerprint?: string | null;
  /** The unit asked for: `b:<batch>`, `l:<link>` or `t:<download id>`. */
  unit: string;
  /** The normalised link, when known — a link already taken today may be fetched again. */
  link: string | null;
  /** This file (link + format + kind), so the file cap counts distinct files, not retries. */
  file: string;
}

export type GuestVerdict = "ok" | "sign-in";

/** Untrusted device id → a key-safe one, or null. */
export function deviceParam(v: unknown): string | null {
  return typeof v === "string" ? v.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64) || null : null;
}

/**
 * WHO the lock is on — the DEVICE, never a shared network (owner, 2026-11-29: "I don't want the shared IP one"). Many
 * phones share one address on a mobile network; locking the address would make every other guest on it sign in.
 *  · `dev:` the device's own id — stops a second download from this browser;
 *  · `fp:`  the device's fingerprint ON this network — survives clearing site data or a private tab ("no reset"),
 *           while a different phone on the same shared address has a different fingerprint and is not touched;
 *  · `ip:`  ONLY when a request carries neither (our app always sends both) — a caller who strips them.
 */
export function guestKeys(req: Pick<GuestRequest, "ip" | "device" | "fingerprint">): string[] {
  const keys: string[] = [];
  if (req.device) keys.push(`dev:${req.device}`);
  if (req.fingerprint) keys.push(`fp:${createHash("sha256").update(`${req.ip}|${req.fingerprint}`).digest("base64url").slice(0, 24)}`);
  return keys.length ? keys : [`ip:${req.ip}`];
}

export async function guestPass(store: GuestStore | null, req: GuestRequest, day = new Date().toISOString().slice(0, 10)): Promise<GuestVerdict> {
  if (!store) return "ok";
  try {
    const who = guestKeys(req);
    const links = (w: string) => `svd:guest:${day}:${w}:links`;
    for (const w of who) {
      // the first unit of the day for this address / device is the only one
      const owner = await store.claim(`svd:guest:${day}:${w}:unit`, req.unit, TTL_SECONDS);
      if (owner === req.unit) continue;
      // a link already taken today (inside the first unit) may be fetched again — History re-opening it
      if (req.link && (await store.has(links(w), req.link))) continue;
      return "sign-in";
    }
    // inside the unit: at most GUEST_MAX_FILES distinct files, counted on every key so neither can be reset alone
    for (const w of who) {
      const filesKey = `svd:guest:${day}:${w}:files`;
      const added = await store.add(filesKey, req.file, TTL_SECONDS);
      if (added === 1 && (await store.count(filesKey)) > GUEST_MAX_FILES) return "sign-in";
    }
    if (req.link) for (const w of who) await store.add(links(w), req.link, TTL_SECONDS);
    return "ok";
  } catch {
    return "ok";
  }
}

/** An in-memory store, for tests. */
export function memoryGuestStore(): GuestStore {
  const kv = new Map<string, string>();
  const sets = new Map<string, Set<string>>();
  const set = (k: string) => sets.get(k) ?? sets.set(k, new Set()).get(k)!;
  return {
    async claim(k, v) {
      if (!kv.has(k)) kv.set(k, v);
      return kv.get(k) ?? null;
    },
    async add(k, m) {
      const s = set(k);
      if (s.has(m)) return 0;
      s.add(m);
      return 1;
    },
    async has(k, m) {
      return set(k).has(m);
    },
    async count(k) {
      return set(k).size;
    },
  };
}
