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

  it("History grid ads never play sound and show no speaker (teeth: without the rule they would)", () => {
    const c = readFileSync(join(process.cwd(), "features/ads-platform/serve/self-ad-creative.tsx"), "utf8");
    const ok = (src: string) =>
      /const SILENT_PLACEMENTS = new Set\(\["history_grid"\]\);/.test(src) &&
      /v\.muted = silent \|\| !adSoundOn\(\);/.test(src) &&
      /ad\.mediaType === "video" && !silent \? \(/.test(src);
    expect(ok(c)).toBe(true);
    expect(ok(c.replace('new Set(["history_grid"])', "new Set([])"))).toBe(false);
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
