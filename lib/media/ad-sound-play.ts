import { installOneAudible } from "./one-audible";
/*
  VIDEO ADS START WITH SOUND (owner, 2026-11-01: "make video ad to play sound on default unless the device is on mute,
  users can mute manually, but history grid ads videos shouldn't play sounds" — this reverses 2026-10-16's "all video
  ads stay mute in default").

  · A browser may refuse sound without a tap: the ad then plays muted, and its speaker turns the sound on.
  · "Unless the device is on mute": a page cannot read an iPhone's silent switch, and a <video>'s sound ignores it.
    Safari 17+ offers one control — navigator.audioSession.type = "ambient" makes the page's sound obey the switch. It is
    set ONLY while an ad is playing with sound, and given back when the last such ad stops, so a reel or a story the
    person chose to watch keeps playing aloud as before. Elsewhere it does not exist and the ad simply plays with sound.
*/

/*
  🔴 SOUND ONLY AT DOWNLOAD COMPLETE (owner, 2026-12-01: "video ad must play sound during Download complete only … have to be
  unmuted before it plays, and if muted it should be unmuted"). This reverses 2026-11-01's "every video ad starts with
  sound": now a video ad is SILENT in every placement except these moments — the download-complete interstitial, the
  download_complete zone and the batch-complete zone. In them it is un-muted before it plays, even when the visitor
  muted an earlier ad (features/ads-platform/serve/ad-sound.ts adSoundForZone). The browser can still refuse sound
  without a tap: the ad then plays muted and its speaker offers the sound — a refusal no page can override.
*/
/*
  🔴 THE FEED'S ADS PLAY WITH SOUND, WITH NO MUTE (owner, 2026-12-02: "make ads on the feed page play sound automatically without
  being able to mute — also for the anonymous feed ad"). feed_banner is the feed's paid placement (lib/ads-platform/slot-registry.ts
  feed_inline), the same for members and guests. Where the browser refuses sound until a tap, the ad plays muted with one
  "Tap for sound" button — a way to turn it ON, never a mute.
*/
export const FORCED_SOUND_ZONES: ReadonlySet<string> = new Set(["feed_banner"]);
/*
  🔴 THE LANDING AND DOWNLOAD PAGE ADS START WITH SOUND (owner, 2026-12-02: "the landing and download page video ad should play
  sound always on default, but users should be able to mute it — it should always play sound first"). The landing is the
  Download page to the ads (lib/ads-platform/pages.ts): its box under the download box, its top banner and the result card. Each
  ad starts with sound even after an earlier one was muted (adSoundForZone); the speaker mutes it.
*/
export const PAGE_SOUND_ZONES: ReadonlySet<string> = new Set([
  "download_page_banner",
  "global_top_banner",
  "download_result_banner",
  // 🔴 the History VIEWER's ad, between the slides (owner, 2026-12-02: "history between slides should always start with sound on, not
  // the history grid — just the history slide"). The grid (history_grid) stays silent with no speaker.
  "history_story",
]);
export const SOUND_ZONES: ReadonlySet<string> = new Set(["download_completed_interstitial", "download_complete", "batch_download_complete", ...FORCED_SOUND_ZONES, ...PAGE_SOUND_ZONES]);
export const adMaySound = (zone: string): boolean => SOUND_ZONES.has(zone);
/** sound on, and no way to mute it (the feed) */
export const adSoundForced = (zone: string): boolean => FORCED_SOUND_ZONES.has(zone);

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

let audibleAds = 0;
let savedType: string | null = null;

function session(): { type: string } | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as AudioSessionNavigator).audioSession ?? null;
}

/*
  🔴 OFF (owner, 2026-12-02: "video ads on the landing, Download, the result card and Download complete don't have a loud sound —
  the audio is low"). The "ambient" audio session that made an ad obey the iPhone's silent switch plays as background sound,
  mixed under everything else — every ad player used it, and every ad was quiet while the videos people open themselves were not.
  Ads now play at the full media volume, like any video. The trade-off: an iPhone on silent still hears an ad — the speaker mutes
  it (the feed's, which has no mute, by the owner's choice). Set true to bring the silent-switch behaviour back.
*/
export const AD_AUDIO_OBEYS_SILENT_SWITCH = false;

/** While this ad is audible, the page's sound obeys the silent switch (where the platform allows it) — off, see above. */
export function obeySilentSwitchWhileAudible(v: HTMLMediaElement): () => void {
  installOneAudible();
  if (!AD_AUDIO_OBEYS_SILENT_SWITCH) return () => {};
  let counted = false;
  const sync = () => {
    const audible = !v.paused && !v.muted;
    if (audible === counted) return;
    counted = audible;
    const s = session();
    if (!s) return;
    try {
      if (audible) {
        if (audibleAds++ === 0) {
          savedType = s.type;
          s.type = "ambient";
        }
      } else if (--audibleAds === 0 && savedType !== null) {
        s.type = savedType;
        savedType = null;
      }
    } catch {
      /* an older Safari that lists audioSession but refuses the type: the ad just plays */
    }
  };
  const events = ["play", "pause", "ended", "volumechange", "emptied"] as const;
  for (const e of events) v.addEventListener(e, sync);
  sync();
  return () => {
    for (const e of events) v.removeEventListener(e, sync);
    if (counted) {
      counted = false;
      const s = session();
      if (s && --audibleAds === 0 && savedType !== null) {
        try {
          s.type = savedType;
        } catch {
          /* ignore */
        }
        savedType = null;
      }
    }
  };
}

/** Starts an ad: with sound when wanted, muted when the browser refuses it. Resolves to what actually happened. */
/**
 * 🔴 SOUND ON THE FIRST TAP (owner, 2026-12-02: "the download and landing page video ads still start muted"). A browser refuses
 * an ad's sound until the visitor has touched the page — on a fresh landing that is always, and no page can override it. So an ad
 * that wanted sound and was held muted turns it on at the visitor's FIRST tap or key anywhere on the page (the paste box, a
 * button…), inside that gesture, where the browser allows it — no hunting for the speaker. `onSound` lets a player update its
 * speaker. Returns the cleanup; it also lets go once used, or when the ad's media is emptied (the ad left).
 */
export function soundOnFirstTap(v: HTMLMediaElement, onSound?: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const events = ["click", "touchend", "keydown"] as const;
  const off = () => {
    for (const e of events) document.removeEventListener(e, on, true);
    v.removeEventListener("emptied", off);
  };
  function on() {
    off();
    if (!v.muted || !v.isConnected) return;
    v.muted = false;
    if (v.paused) void v.play().catch(() => {});
    onSound?.();
  }
  for (const e of events) document.addEventListener(e, on, { capture: true, passive: true });
  v.addEventListener("emptied", off, { once: true });
  return off;
}

export async function playAd(v: HTMLVideoElement, withSound: boolean): Promise<"sound" | "muted" | "blocked"> {
  // one sound at a time, page-wide: the newest audible media mutes the others (lib/media/one-audible.ts)
  installOneAudible();
  v.muted = !withSound;
  try {
    await v.play();
    return withSound ? "sound" : "muted";
  } catch {
    if (!withSound) return "blocked";
    v.muted = true;
    try {
      await v.play();
      return "muted";
    } catch {
      return "blocked";
    }
  }
}
