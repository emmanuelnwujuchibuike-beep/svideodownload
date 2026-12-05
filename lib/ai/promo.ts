/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE FRENZ AI POPUP — when it may show (owner, 2026-12-05)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * "a pop up on the landing/Download page that shows 5 seconds after landing, a light pop up that shows about
 *  frenz Ai with a Frenz ai button to try and also a maybe later ... It should show only 5 times a week."
 *
 * PURE and tiny: the trigger that ships in the app shell imports only this (a few hundred bytes); the popup
 * itself is a dynamic import fetched when it is about to show (features/ai/promo/frenz-ai-promo.tsx).
 *
 *   where   the landing (`/`, guests — a member's `/` goes to /downloads) and the Download page (`/downloads`)
 *   when    5 s after the page opened, with the tab in view and no other dialog open
 *   how often   at most 5 times in any 7 days, on this device (a ROLLING week, so it can never bunch up
 *               10 shows across a calendar-week boundary), and once per visit (tab session)
 */
export const AI_PROMO = {
  delayMs: 5_000,
  perWeek: 5,
  weekMs: 7 * 24 * 60 * 60 * 1000,
  /** localStorage: the times it was shown, newest last. */
  storageKey: "frenz.aiPromo.shown.v1",
  /** sessionStorage: shown in this visit already. */
  sessionKey: "frenz.aiPromo.session.v1",
} as const;

/** The landing and the Download page — exactly, so no other page opens it. */
export function isAiPromoPage(pathname: string): boolean {
  return pathname === "/" || pathname === "/downloads";
}

/** The shows that still count: inside the last 7 days, read defensively (a hand-edited value is ignored, never trusted). */
export function recentShows(raw: string | null, now: number): number[] {
  let list: unknown;
  try {
    list = raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list.filter((t): t is number => typeof t === "number" && Number.isFinite(t) && t <= now && now - t < AI_PROMO.weekMs).slice(-AI_PROMO.perWeek);
}

/** May it show now? Fewer than 5 shows in the last 7 days. */
export function aiPromoDue(raw: string | null, now: number): boolean {
  return recentShows(raw, now).length < AI_PROMO.perWeek;
}

/** The stored value after one more show. */
export function withShow(raw: string | null, now: number): string {
  return JSON.stringify([...recentShows(raw, now), now].slice(-AI_PROMO.perWeek));
}
