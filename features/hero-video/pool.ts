import type { HeroVideoSlide } from "@/lib/hero-video/model";

/**
 * The hero videos kept while the visitor is on another page (owner, 2026-12-04: "when I navigate out of the landing or
 * download page and return the hero start from afresh to load which is very bad"). Leaving takes the <video> elements out
 * of the page — paused, silent, with what they had downloaded — and coming back puts the same elements back, so the hero
 * carries on from its frame with nothing reloaded. One hero (keyed by its two video URLs); a full page load starts empty.
 *
 * The landing, /downloads and the Frenz AI page show the SAME two videos, so the key is the same and the elements travel
 * between them (owner, 2026-12-05: "once the download or landing hero loads it should show in the ai page").
 */
export const heroPool = new Map<string, { videos: HTMLVideoElement[]; index: number }>();

/**
 * The heroes playing right now, by key. A tap from the landing to the Frenz AI page renders the new page while the old
 * hero is still attached (its videos reach the pool only when it unmounts), so the new page checks this too: if the hero
 * is live, it writes only the poster — never a second <video> that downloads the same file again beside the one already
 * playing — and its engine takes the kept videos a moment later.
 */
export const heroLive = new Set<string>();

/** One hero's identity (the pool and the live set): its slides' files — a picture slide's picture. */
export function heroKey(slides: HeroVideoSlide[]): string {
  return slides.map((s) => s.video || s.poster).join("|");
}
