/**
 * The hero videos kept while the visitor is on another page (owner, 2026-12-04: "when I navigate out of the landing or
 * download page and return the hero start from afresh to load which is very bad"). Leaving takes the <video> elements out
 * of the page — paused, silent, with what they had downloaded — and coming back puts the same elements back, so the hero
 * carries on from its frame with nothing reloaded. One hero (keyed by its two video URLs); a full page load starts empty.
 */
export const heroPool = new Map<string, { videos: HTMLVideoElement[]; index: number }>();
