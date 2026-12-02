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
      /const want = forced \|\| \(autoSound \? adSoundOn\(\) : tappedRef\.current\);/.test(src) &&
      // the speaker everywhere except the History grid (owner, 2026-12-01)
      /const noSpeaker = placement === "history_grid";/.test(src) &&
      // a video's speaker, and a slideshow's when it has a track (0334)
      // (the feed's speaker only while the browser holds its sound back — 2026-12-02)
      /\(ad\.mediaType === "video" \|\| \(isSlides && ad\.audio\)\) && !noSpeaker && \(!forced \|\| soundBlocked\) \? \(/.test(src) &&
      // a tap elsewhere never turns on the session's sound
      /\} else if \(autoSound\) setAdSound\(next\);\s*else setTapped\(next\);/.test(src);
    expect(ok(c)).toBe(true);
    expect(ok(c.replace("const autoSound = adMaySound(placement);", "const autoSound = true;"))).toBe(false);
    expect(ok(c.replace('&& !noSpeaker && (!forced || soundBlocked) ? (', "&& autoSound ? ("))).toBe(false);
  });

  /*
    Owner, 2026-12-02: "make videos on the result card always play, but the sound shouldn't start playing before the video shows and
    plays", and "users who mute the download reward ad will be asked to unmute to get the download reward or upgrade to Pro".
  */
  it("picture before sound, the result card always plays, and a muted reward ad asks for its sound back (teeth)", () => {
    const c = readFileSync(join(process.cwd(), "features/ads-platform/serve/self-ad-creative.tsx"), "utf8");
    const i = readFileSync(join(process.cwd(), "features/ads-platform/serve/self-interstitial.tsx"), "utf8");
    const ok = (src: string, inter: string) =>
      // every ad starts muted; sound only after its first frame is on screen
      src.includes("// picture first: muted until its first frame shows\n      v.muted = true;") &&
      src.includes(".then(soundAfterFirstFrame)") &&
      src.includes("rv.requestVideoFrameCallback(on)") &&
      // the result card plays while any part of it is on screen, and again on return
      src.includes('const alwaysPlay = placement === "download_result_banner";') &&
      // 2026-12-02: starts at 15 % shown, keeps playing while any part is on screen (the result card: any part, always)
      src.includes("const visibleEnough = () => (inFeed ? feedTurn && ratio > 0 : ratio > 0 && (alwaysPlay || !v.paused || ratio >= START_RATIO));") &&
      // muting the reward ad stops it and asks for the sound back
      src.includes("const gate = !!soundGate && !next;") &&
      src.includes("if (gate) video.current?.pause();") &&
      src.includes("Turn the sound on to get your download") &&
      inter.includes("soundGate={adMaySound(placement) && !swipeNext ? { pro: proButton } : undefined}");
    expect(ok(c, i)).toBe(true);
    expect(ok(c.replace("// picture first: muted until its first frame shows\n      v.muted = true;", "v.muted = false;"), i)).toBe(false);
    expect(ok(c.replace("const visibleEnough = () => (inFeed ? feedTurn && ratio > 0 : ratio > 0 && (alwaysPlay || !v.paused || ratio >= START_RATIO));", "const visibleEnough = () => ratio >= 0.5;"), i)).toBe(false);
    expect(ok(c.replace("if (gate) video.current?.pause();", ""), i)).toBe(false);
    expect(ok(c, i.replace("soundGate={adMaySound(placement) && !swipeNext ? { pro: proButton } : undefined}", ""))).toBe(false);
  });

  it("the feed ad has no mute — its speaker shows only while the browser holds the sound back, and only turns it on (teeth)", () => {
    const c = readFileSync(join(process.cwd(), "features/ads-platform/serve/self-ad-creative.tsx"), "utf8");
    const lock = readFileSync(join(process.cwd(), "features/feed/guest-feed-lock.tsx"), "utf8");
    const ok = (src: string, l: string) =>
      src.includes("const audible = forced ? !soundBlocked :") &&
      src.includes("setSound(forced ? true : !audible);") &&
      src.includes("&& !noSpeaker && (!forced || soundBlocked) ? (") &&
      src.includes("const want = forced || (autoSound ? adSoundOn() : tappedRef.current);") &&
      // a guest's "Tap for sound" goes through the feed lock
      src.includes('data-guest-ok=""') &&
      l.includes('if (allowed(e)) return;');
    expect(ok(c, lock)).toBe(true);
    expect(ok(c.replace("setSound(forced ? true : !audible);", "setSound(!audible);"), lock)).toBe(false);
    expect(ok(c.replace("&& !noSpeaker && (!forced || soundBlocked) ? (", "&& !noSpeaker ? ("), lock)).toBe(false);
    expect(ok(c, lock.replace("if (allowed(e)) return;", ""))).toBe(false);
  });

  it("owner 2026-12-01: sound at Download complete ONLY, and there it is un-muted before it plays even if an earlier ad was muted", async () => {
    const { adMaySound, adSoundForced, SOUND_ZONES } = await import("@/lib/media/ad-sound-play");
    // 2026-12-02: + the feed (sound, no mute) and the landing / Download page ads (sound first, may be muted)
    expect([...SOUND_ZONES].sort()).toEqual([
      "batch_download_complete",
      "download_complete",
      "download_completed_interstitial",
      "download_page_banner",
      "download_result_banner",
      "feed_banner",
      "global_top_banner",
      "history_story",
    ]);
    expect(adSoundForced("feed_banner")).toBe(true);
    for (const z of ["download_page_banner", "download_result_banner", "global_top_banner", "download_completed_interstitial"]) expect(adSoundForced(z), z).toBe(false);
    for (const z of ["history_grid", "reels_banner", "idle_interstitial", "batch_download_gate", "reward_video", "hd_download_reward"]) expect(adMaySound(z), z).toBe(false);
    const { adSoundForZone, adSoundOn, setAdSound } = await import("./ad-sound");
    setAdSound(false); // the visitor muted an earlier ad
    expect(adSoundForZone("history_grid")).toBe(false);
    expect(adSoundOn()).toBe(false); // a silent placement does not touch the session choice
    expect(adSoundForZone("download_completed_interstitial")).toBe(true);
    expect(adSoundOn()).toBe(true); // ...but Download complete un-mutes it
    // 2026-12-02: the network result-card and reward videos start WITH sound too, and a held-back sound comes on at the first tap
    const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
    for (const f of ["features/monetization/result-ad.tsx", "features/monetization/rewarded-ad.tsx"]) {
      const s = read(f);
      expect(s, f).toMatch(/void playAd\(v, true\)\.then\(\(r\) => \{\s*if \(r === "muted"\) soundOnFirstTap\(v\);/);
      expect(s, f).not.toContain("void playAd(v, false);");
    }
    const vast = read("features/monetization/vast-interstitial/overlay.ts");
    expect(vast).toContain("video.muted = !adSoundForZone(zone);");
    expect(vast).toContain("void playAd(video, adSoundForZone(zone))");
    expect(vast).toContain("root.appendChild(mute);");
  });

  it("a video ad never freezes on its poster: no un-mute before the first tap, and any pause it causes resumes muted (teeth)", () => {
    const c = readFileSync(join(process.cwd(), "features/ads-platform/serve/self-ad-creative.tsx"), "utf8");
    const ok = (s: string) =>
      // before the visitor has touched the page, the sound waits for the first tap — the video is never paused by trying
      /if \(ua && !ua\.hasBeenActive\) \{\s*setSoundBlocked\(true\);\s*return;\s*\}/.test(s) &&
      // a refused un-mute (the browser paused it) resumes muted whatever it did to `muted` — only while still on screen
      s.includes('if (v.paused && visibleEnough() && document.visibilityState === "visible") {');
    expect(ok(c)).toBe(true);
    expect(ok(c.replace("if (ua && !ua.hasBeenActive) {", "if (false) {"))).toBe(false);
    expect(ok(c.replace('if (v.paused && visibleEnough() && document.visibilityState === "visible") {', "if (v.paused && !v.muted) {"))).toBe(false);
  });

  it("heard once, always heard: scrolling away and back never mutes an ad that played with sound (owner, 2026-12-02)", () => {
    const c = readFileSync(join(process.cwd(), "features/ads-platform/serve/self-ad-creative.tsx"), "utf8");
    const ok = (s: string) =>
      // a scroll that only crosses a visibility line leaves a playing ad alone
      s.includes("if (!v.paused) return;\n      claimPlayback(v);") &&
      // heard before → resume unmuted at once, not through the muted "picture first" start
      /if \(heardRef\.current && wants\) \{\s*v\.muted = false;\s*void v\.play\(\)/.test(s) &&
      // every way it becomes heard is remembered: allowed by the browser, the first tap, the speaker
      s.includes("} else if (!v.muted) heardRef.current = true;") &&
      s.includes("if (next) heardRef.current = true;") &&
      /soundOnFirstTap\(el, \(\) => \{\s*heardRef\.current = true;/.test(s);
    expect(ok(c)).toBe(true);
    expect(ok(c.replace("if (!v.paused) return;\n      claimPlayback(v);", "claimPlayback(v);"))).toBe(false);
    expect(ok(c.replace("if (heardRef.current && wants) {", "if (false) {"))).toBe(false);
  });

  it("a sound the browser held back comes on at the visitor's first tap anywhere — once (owner, 2026-12-02)", async () => {
    const { soundOnFirstTap } = await import("@/lib/media/ad-sound-play");
    const docListeners = new Map<string, () => void>();
    vi.stubGlobal("document", {
      addEventListener: (t: string, f: () => void) => docListeners.set(t, f),
      removeEventListener: (t: string) => docListeners.delete(t),
    });
    const play = vi.fn(async () => {});
    const v = { muted: true, paused: true, isConnected: true, play, addEventListener: () => {}, removeEventListener: () => {} };
    const heard = vi.fn();
    soundOnFirstTap(v as unknown as HTMLVideoElement, heard);
    expect([...docListeners.keys()].sort()).toEqual(["click", "keydown", "touchend"]);
    docListeners.get("touchend")!();
    expect(v.muted).toBe(false);
    expect(play).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(docListeners.size).toBe(0); // once, then gone
    // teeth: an ad the visitor muted is not touched (it was never handed over), and a gone ad is left alone
    const gone = { ...v, muted: true, isConnected: false, play: vi.fn(async () => {}) };
    soundOnFirstTap(gone as unknown as HTMLVideoElement);
    docListeners.get("click")!();
    expect(gone.muted).toBe(true);
    vi.unstubAllGlobals();
    const c = readFileSync(join(process.cwd(), "features/ads-platform/serve/self-ad-creative.tsx"), "utf8");
    expect(c).toMatch(/return soundOnFirstTap\(el, \(\) => \{\s*heardRef\.current = true;\s*setSoundBlocked\(false\);/);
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
    // 2026-12-02 (owner: "the audio is low"): the "ambient" session played ads as quiet background sound — OFF, so an ad plays
    // at the full media volume. Teeth: switching it back on would turn this red.
    const { AD_AUDIO_OBEYS_SILENT_SWITCH } = await import("@/lib/media/ad-sound-play");
    expect(AD_AUDIO_OBEYS_SILENT_SWITCH).toBe(false);
    const release = obeySilentSwitchWhileAudible(audible as unknown as HTMLVideoElement);
    expect(session.type).toBe("auto"); // never touched
    audible.paused = true;
    listeners.get("pause")?.();
    expect(session.type).toBe("auto");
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
    // 2026-12-02: the same conditions, written as "do not start unless" (and the reward ad waits while its sound is wanted back)
    expect(c).toContain('if (!visibleEnough() || document.visibilityState !== "visible" || (!ownsSurface && isSuspended()) || dialogCovers(v) || gatedRef.current) {');
    expect(c).toContain("claimPlayback(v);"); // so suspendPlayback() can pause it
    expect(c).toMatch(/<video[\s\S]{0,400}\n\s+muted\n/); // the element starts muted: no first frame of sound
    const player = readFileSync(join(process.cwd(), "features/downloads/download-player.tsx"), "utf8");
    expect(player).toContain("const releasePlayback = suspendPlayback();");
    expect(player).toContain("releasePlayback();");
  });
});
