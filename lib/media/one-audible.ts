/**
 * 🔴 ONE SOUND AT A TIME, PAGE-WIDE (owner, 2026-12-04: "video ad on the download result card shouldn't be playing sound
 * when the download reward starts on top of it" — and the hero video beside the ads: "clash with both audio and playback").
 *
 * The NEWEST audible media wins: the moment any <video>/<audio> in the page starts playing — or is unmuted — with sound,
 * every OTHER audible one is muted (not paused: its picture goes on, its sound stops). One capture-phase listener on the
 * document sees every media element, whoever made it (a self-serve ad, a VAST reward ad, the hero, a reel), so no player
 * has to know about the others. A muted player that keeps its own sound state listens for `volumechange` and shows
 * itself muted (features/ads-platform/serve/self-ad-creative.tsx, features/hero-video/hero-video-engine.ts).
 *
 * Installed once (idempotent) by whatever plays sound first: lib/media/ad-sound-play.ts and the hero engine.
 */

const FLAG = "__frenzOneAudible";

export function installOneAudible(): void {
  if (typeof document === "undefined") return;
  const w = window as unknown as Record<string, unknown>;
  if (w[FLAG]) return;
  w[FLAG] = true;

  const silenceOthers = (keep: HTMLMediaElement) => {
    for (const m of document.querySelectorAll<HTMLMediaElement>("video, audio")) {
      if (m !== keep && !m.muted && !m.paused) m.muted = true;
    }
  };
  const onMedia = (e: Event) => {
    const m = e.target;
    if (m instanceof HTMLMediaElement && !m.muted && !m.paused && m.volume > 0) silenceOthers(m);
  };
  // media events do not bubble — the capture phase sees them on the document
  document.addEventListener("playing", onMedia, true);
  document.addEventListener("volumechange", onMedia, true);
}
