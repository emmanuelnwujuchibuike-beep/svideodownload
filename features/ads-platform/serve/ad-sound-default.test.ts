import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

/*
  Owner, 2026-10-16: "History grid ad plays sound in background even when the sound is not turned on, no sound
  should play when is not turned on, all video ads stay mute in default, and no sounds should play in background".
*/

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("ad sound", () => {
  // REVERSED 2026-11-01 (owner: "make video ad to play sound on default unless the device is on mute, users can mute
  // manually, but history grid ads videos shouldn't play sounds")
  it("starts ON for video ads; the person's mute holds for the session", async () => {
    const s = await import("./ad-sound");
    expect(s.adSoundOn()).toBe(true);
    s.setAdSound(false);
    expect(s.adSoundOn()).toBe(false);
    vi.resetModules();
    expect((await import("./ad-sound")).adSoundOn()).toBe(true); // a new page: sound again
  });

  it("only the Download complete moments play sound on their own; elsewhere an ad starts muted with its speaker (teeth: without the rule they would)", () => {
    const c = readFileSync(join(process.cwd(), "features/ads-platform/serve/self-ad-creative.tsx"), "utf8");
    const ok = (src: string) =>
      /const autoSound = adMaySound\(placement\);/.test(src) &&
      // elsewhere: muted unless the visitor tapped THIS ad's speaker
      /v\.muted = autoSound \? !adSoundOn\(\) : !tappedRef\.current;/.test(src) &&
      // the speaker everywhere except the History grid (owner, 2026-12-01)
      /const noSpeaker = placement === "history_grid";/.test(src) &&
      /ad\.mediaType === "video" && !noSpeaker \? \(/.test(src) &&
      // a tap elsewhere never turns on the session's sound
      /if \(autoSound\) setAdSound\(next\);\s*else setTapped\(next\);/.test(src);
    expect(ok(c)).toBe(true);
    expect(ok(c.replace("const autoSound = adMaySound(placement);", "const autoSound = true;"))).toBe(false);
    expect(ok(c.replace('{ad.mediaType === "video" && !noSpeaker ? (', '{ad.mediaType === "video" && autoSound ? ('))).toBe(false);
  });

  it("owner 2026-12-01: sound at Download complete ONLY, and there it is un-muted before it plays even if an earlier ad was muted", async () => {
    const { adMaySound, SOUND_ZONES } = await import("@/lib/media/ad-sound-play");
    expect([...SOUND_ZONES].sort()).toEqual(["batch_download_complete", "download_complete", "download_completed_interstitial"]);
    for (const z of ["history_grid", "download_result_banner", "reels_banner", "idle_interstitial", "batch_download_gate", "reward_video", "hd_download_reward"]) expect(adMaySound(z), z).toBe(false);
    const { adSoundForZone, adSoundOn, setAdSound } = await import("./ad-sound");
    setAdSound(false); // the visitor muted an earlier ad
    expect(adSoundForZone("history_grid")).toBe(false);
    expect(adSoundOn()).toBe(false); // a silent placement does not touch the session choice
    expect(adSoundForZone("download_completed_interstitial")).toBe(true);
    expect(adSoundOn()).toBe(true); // ...but Download complete un-mutes it
    // the other players are silent too: no sound call left in the result ad, the reward video or the VAST overlay outside the rule
    const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
    expect(read("features/monetization/result-ad.tsx")).toContain("void playAd(v, false);");
    expect(read("features/monetization/rewarded-ad.tsx")).toContain("void playAd(v, false);");
    const vast = read("features/monetization/vast-interstitial/overlay.ts");
    expect(vast).toContain("video.muted = !adSoundForZone(zone);");
    expect(vast).toContain("void playAd(video, adSoundForZone(zone))");
    expect(vast).toContain("root.appendChild(mute);");
  });

  it("a refused sound falls back to muted playback; the silent switch is obeyed only while an ad is audible", async () => {
    const { obeySilentSwitchWhileAudible, playAd } = await import("@/lib/media/ad-sound-play");
    const listeners = new Map<string, () => void>();
    const v = {
      muted: false,
      paused: true,
      play: vi.fn(async function (this: { muted: boolean; paused: boolean }) {
        if (!this.muted) throw new Error("NotAllowedError");
        this.paused = false;
      }),
      addEventListener: (t: string, f: () => void) => listeners.set(t, f),
      removeEventListener: (t: string) => listeners.delete(t),
    };
    expect(await playAd(v as unknown as HTMLVideoElement, true)).toBe("muted");
    expect(v.muted).toBe(true);

    const session = { type: "auto" };
    vi.stubGlobal("navigator", { audioSession: session });
    const audible = { muted: false, paused: false, addEventListener: (t: string, f: () => void) => listeners.set(t, f), removeEventListener: () => {} };
    const release = obeySilentSwitchWhileAudible(audible as unknown as HTMLVideoElement);
    expect(session.type).toBe("ambient");
    audible.paused = true;
    listeners.get("pause")!();
    expect(session.type).toBe("auto"); // given back the moment it stops
    release();
  });

  it("a dialog covers an ad that is not inside it — and never the full-screen ad's own video", async () => {
    const adInGrid = { id: "grid-ad" };
    const adInDialog = { id: "dialog-ad" };
    const viewer = { getClientRects: () => [1], contains: (el: unknown) => el === adInDialog };
    const hiddenDialog = { getClientRects: () => [], contains: () => false };
    let open: unknown[] = [];
    const selectors: string[] = [];
    vi.stubGlobal("document", { querySelectorAll: (sel: string) => (selectors.push(sel), open) });
    const { dialogCovers } = await import("@/lib/ui/modal-open");
    expect(dialogCovers(adInGrid as unknown as Element)).toBe(false); // nothing open
    open = [hiddenDialog];
    expect(dialogCovers(adInGrid as unknown as Element)).toBe(false); // mounted but not on screen
    open = [viewer];
    expect(dialogCovers(adInGrid as unknown as Element)).toBe(true); // the History player over the grid
    expect(dialogCovers(adInDialog as unknown as Element)).toBe(false); // the ad inside the dialog plays
    expect(selectors[0]).toContain("dialog[open]"); // a native <dialog> (the History player) counts too
  });

  it("the occlusion gate really pauses the video holding playback, and holds it while open", async () => {
    const vc = await import("@/lib/media/video-coordinator");
    const ad = { pause: vi.fn() };
    vc.claimPlayback(ad as never);
    const release = vc.suspendPlayback();
    expect(ad.pause).toHaveBeenCalledTimes(1);
    expect(vc.isSuspended()).toBe(true);
    release();
    expect(vc.isSuspended()).toBe(false);
  });

  it("an ad never starts under a cover, and the History player holds the occlusion gate", () => {
    const c = readFileSync(join(process.cwd(), "features/ads-platform/serve/self-ad-creative.tsx"), "utf8");
    // 2026-10-17: an ad that IS the surface (the Reels slide) ignores the suspension it sits inside; every other ad obeys it
    expect(c).toContain('document.visibilityState === "visible" && (ownsSurface || !isSuspended()) && !dialogCovers(v)) {');
    expect(c).toContain("claimPlayback(v);"); // so suspendPlayback() can pause it
    expect(c).toMatch(/<video[\s\S]{0,400}\n\s+muted\n/); // the element starts muted: no first frame of sound
    const player = readFileSync(join(process.cwd(), "features/downloads/download-player.tsx"), "utf8");
    expect(player).toContain("const releasePlayback = suspendPlayback();");
    expect(player).toContain("releasePlayback();");
  });
});
