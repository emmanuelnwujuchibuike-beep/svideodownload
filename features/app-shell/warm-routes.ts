/**
 * The bottom nav's idle warm-up for a SIGNED-OUT visitor: the public tabs a
 * guest actually has (History, Profile's /profile doorway).
 * Members keep the owner's list in mobile-nav.tsx. Plain .ts so tests can
 * import it without a JSX transform.
 */
// /messages (static) and /friends (static for a guest — middleware rewrites it to app/(app)/guest/friends) joined
// 2026-10-31: the owner saw the stripe loader on a guest's Chats and Friends taps; warmed after load, they open at once
export const GUEST_WARM_ROUTES = ["/history", "/profile", "/messages", "/friends"] as const;

/**
 * Warmed FIRST once the page has loaded (afterPageLoad) — ahead of every other tab.
 * Since 2026-10-27 not at mount: that competed with the cold entry page itself.
 *
 * MEASURED 2026-10-10 (cold landing, iPhone 13, 4x CPU, 1.6 Mbps, tap at 5 s,
 * n=6): History took 5.6 s to paint because its prefetch was issued LAST —
 * after every visible tab and link had viewport-prefetched its own route and
 * JavaScript — so its page chunk did not even start downloading until 6.5 s
 * after the tap. Blocking those other prefetches alone took it to 2.7 s.
 * Nothing loses its warm-up; History just stops queueing behind the rest.
 */
export const FIRST_WARM_ROUTE = "/history";

/** The latest the warm-up waits after the page shows (see afterPageLoad). */
export const WARM_AFTER_MS = 1000;

/*
  🔴 ONE WARM-UP AT A TIME, NEVER UNDER A FINGER (owner, 2026-11-01: "the landing and Download page feels slow when
  opening"). Measured on production (iPhone 13 profile, 4x CPU): once loaded, the landing warmed SEVEN other pages in one
  burst — 108 requests after load, 55 of them scripts, 2.9 s of main-thread blocking — exactly while the visitor began to
  scroll and tap. Every warm-up still happens (navigation stays instant), but through one queue: one page per idle
  moment, WARM_SPACING_MS apart within a burst, and none while the person is touching, scrolling or typing (WARM_QUIET_MS).
*/
export const WARM_SPACING_MS = 600;
export const WARM_QUIET_MS = 800;

type IdleWindow = Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };

const queue: (() => void)[] = [];
let pumping = false;
let lastTask = Number.NEGATIVE_INFINITY;
let lastInput = Number.NEGATIVE_INFINITY;
let listening = false;
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const noteInput = () => {
  lastInput = now();
};

function pump(): void {
  if (pumping || !queue.length) return;
  pumping = true;
  if (!listening) {
    listening = true;
    for (const t of ["pointerdown", "touchmove", "wheel", "keydown", "scroll"]) window.addEventListener(t, noteInput, { capture: true, passive: true });
  }
  const w = window as IdleWindow;
  const step = () => {
    const wait = Math.max(lastTask + WARM_SPACING_MS - now(), lastInput + WARM_QUIET_MS - now());
    if (wait > 0) {
      setTimeout(step, wait);
      return;
    }
    const run = () => {
      // input arrived while waiting for idle: wait again
      if (now() - lastInput < WARM_QUIET_MS) return step();
      const task = queue.shift();
      pumping = false;
      if (task) {
        lastTask = now();
        try {
          task();
        } catch {
          /* a warm-up is never worth an error */
        }
      }
      pump();
    };
    if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 3000 });
    else setTimeout(run, 50);
  };
  step();
}

/** Tests only: a fresh queue between cases (the queue is module state). */
export function resetWarmQueueForTests(): void {
  queue.length = 0;
  pumping = false;
  lastTask = Number.NEGATIVE_INFINITY;
  lastInput = Number.NEGATIVE_INFINITY;
}

/** Run `fn` once the page has loaded (or a second has passed, or the first touch) and the browser is idle — in the one
 *  warm-up queue (above). Returns a cancel. */
export function afterPageLoad(fn: () => void): () => void {
  let cancelled = false;
  const task = () => {
    if (!cancelled) fn();
  };
  const go = () => {
    if (cancelled) return;
    queue.push(task);
    pump();
  };
  /*
    Owner, 2026-10-28: "the Friends navigation and other navigation now load on tap instead of opening instantly".
    `load` waits for EVERY image and ad on the page — many seconds on /downloads — so the tabs were often not warm
    yet when tapped. Now whichever comes first: the load, WARM_AFTER_MS after the page shows (the first screen has had
    the connection to itself by then), or the member's first touch. Runs once.
  */
  let fallback: ReturnType<typeof setTimeout> | null = null;
  let started = false;
  const once = () => {
    if (started) return;
    started = true;
    window.removeEventListener("load", once);
    window.removeEventListener("pointerdown", once, true);
    if (fallback) clearTimeout(fallback);
    go();
  };
  if (document.readyState === "complete") once();
  else {
    window.addEventListener("load", once, { once: true });
    window.addEventListener("pointerdown", once, { capture: true, once: true, passive: true });
    fallback = setTimeout(once, WARM_AFTER_MS);
  }
  return () => {
    cancelled = true;
    if (fallback) clearTimeout(fallback);
    window.removeEventListener("load", once);
    window.removeEventListener("pointerdown", once, true);
    const i = queue.indexOf(task);
    if (i >= 0) queue.splice(i, 1);
  };
}

/** The desktop sidebar's idle warm-up for a signed-out visitor: its public links. */
export const SIDEBAR_GUEST_WARM_ROUTES = ["/reels", "/sounds"] as const;

