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
