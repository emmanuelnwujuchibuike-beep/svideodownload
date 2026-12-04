import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";

/**
 * ONE FREE DOWNLOAD FOR A GUEST, THEN SIGN UP (owner, 2026-11-27).
 *
 * "Make anonymous users see a sign in prompt that opens the sign in page instantly after the 1st download, so they
 * have to sign in or log in to continue." A visitor without an account gets their first download; the next one
 * opens the sign-up prompt instead of starting (features/downloads/guest-sign-in-gate.tsx).
 *
 * ── How "already had one" is known, with no request ──────────────────────────
 * A completed guest download is written here (`recordGuestDownload`, from the download manager's success path), and
 * the guest's own History counts too — so a visitor who downloaded before this shipped is not handed a second free
 * one. Both live in this browser, which is the point: no network round trip on the tap, nothing added to the
 * landing's budget. It is a sign-up prompt, not a lock — someone who wipes their site data gets one more download.
 * The server's daily cap still applies to everyone.
 *
 * ── What is NOT a second download ─────────────────────────────────────────────
 *  · the other files of the SAME batch (a 12-photo slideshow is one thing the guest asked for) — the batch id of
 *    the first download is remembered and lets its siblings through;
 *  · a retry of a first download that FAILED — only a completed download is counted.
 *
 * Dependency-free apart from the cookie test, because the listener that shows the prompt is mounted on every page.
 */

export const GUEST_SIGN_IN_EVENT = "frenz:downloads:guest-sign-in";

const KEY = "frenz:guest-downloads:v1";

interface GuestDownloads {
  /** Completed downloads made without an account. */
  done: number;
  /** The batch the first one belonged to — its siblings are the same download. */
  batch: string | null;
}

function read(): GuestDownloads {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return { done: 0, batch: null };
    const v = JSON.parse(raw) as Partial<GuestDownloads>;
    return { done: typeof v.done === "number" && v.done > 0 ? v.done : 0, batch: typeof v.batch === "string" ? v.batch : null };
  } catch {
    return { done: 0, batch: null };
  }
}

/** A guest's download finished. No-op for a member (they have an account already). */
export function recordGuestDownload(batchId?: string | null): void {
  if (typeof window === "undefined" || hasAuthCookie()) return;
  const cur = read();
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ done: cur.done + 1, batch: cur.done === 0 ? (batchId ?? null) : cur.batch }));
  } catch {
    /* storage blocked — History still counts below */
  }
}

/**
 * True when this download must wait for an account: no session cookie, and this browser already finished a guest
 * download that this one is not part of. `completedInHistory` = the guest's completed History records (the caller
 * already holds the snapshot; this module stays free of the store).
 */
export function guestMustSignIn(opts: { batchId?: string | null; completedInHistory?: number } = {}): boolean {
  if (typeof window === "undefined" || hasAuthCookie()) return false;
  // the SERVER already refused this guest today: the prompt at once, before any fetch or ad (markGuestLocked)
  if (guestLockedToday()) return true;
  const cur = read();
  if (opts.batchId && cur.batch && opts.batchId === cur.batch) return false;
  return cur.done >= 1 || (opts.completedInHistory ?? 0) >= 1;
}

/** Ask the app shell to open the sign-up prompt (guest-sign-in-gate.tsx). */
export function requestGuestSignIn(): void {
  try {
    window.dispatchEvent(new Event(GUEST_SIGN_IN_EVENT));
  } catch {
    /* no window */
  }
}

/*
  🔴 REMEMBER THE SERVER'S "SIGN IN" (owner, 2026-12-04: "an anonymous user retried a download 34 times — maybe he didn't
  see the login prompt"). The server's lock (lib/downloads/guest-pass.ts) keys on the device's fingerprint, so a guest who
  cleared their browser, opened a private tab or an in-app browser looks NEW to this file — every tap went through the
  link fetch (and a reward ad) only to be refused at the end, again and again. Once the server says so, this browser
  knows it for the rest of the UTC day: the next tap opens the sign-up prompt at once. Signing in clears it (hasAuthCookie).
*/
const LOCK_KEY = "frenz:guest-locked:v1";
const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** The server refused a guest download today (SIGN_IN_REQUIRED). */
export function markGuestLocked(now: number = Date.now()): void {
  try {
    window.localStorage.setItem(LOCK_KEY, utcDay(now));
  } catch {
    /* storage blocked — the server keeps refusing, and the prompt still opens on each refusal */
  }
}

export function guestLockedToday(now: number = Date.now()): boolean {
  try {
    return window.localStorage.getItem(LOCK_KEY) === utcDay(now);
  } catch {
    return false;
  }
}
