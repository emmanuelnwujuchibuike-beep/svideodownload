import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DOUBLE_TAP_MS, doubleTapAction, tapKind } from "./media-tap";

const card = readFileSync(join(__dirname, "FeedCard.tsx"), "utf8");
const layout = readFileSync(join(__dirname, "..", "..", "app", "_layout.tsx"), "utf8");

describe("double tap to like", () => {
  it("two taps inside the window are a double tap; a slow second tap starts over", () => {
    expect(tapKind(null, 1000)).toBe("first");
    expect(tapKind(1000, 1000 + DOUBLE_TAP_MS)).toBe("double");
    expect(tapKind(1000, 1000 + DOUBLE_TAP_MS + 1)).toBe("first");
  });
  it("likes an unliked post, never unlikes, and asks a signed-out visitor to sign in", () => {
    expect(doubleTapAction(false, true)).toBe("like");
    expect(doubleTapAction(true, true)).toBe("heart-only");
    expect(doubleTapAction(false, false)).toBe("sign-in");
  });
  it("the card wraps its media in the tap layer and likes through onReact", () => {
    expect(card).toMatch(/<MediaTap[\s\S]*onDouble=\{\(\) => \{[\s\S]*doubleTapAction\(item\.viewerLiked, signedIn\)[\s\S]*onReact\(item, "like"\)/);
    expect(card).toContain("</MediaTap>");
  });
});

describe("feed sound", () => {
  it("one tap on a video opens it in Reels (owner 2026-12-19); only the sound button mutes", () => {
    expect(card).toMatch(/onSingle=\{plan\.kind === "video" \? \(\) => openReel\(\) : undefined\}/);
    expect(card).not.toMatch(/onSingle=\{[^}]*setFeedMuted/);
    // the old full-size Pressable over the video would swallow the double tap — it must be gone
    expect(card).not.toMatch(/onPress=\{\(\) => setFeedMuted\(!muted\)\} style=\{StyleSheet\.absoluteFill\}/);
  });
  it("sound plays with the iPhone's silent switch on", () => {
    expect(layout).toMatch(/setAudioModeAsync\(\{ playsInSilentMode: true \}\)/);
  });
});

describe("double tap on full-screen video", () => {
  const reels = readFileSync(join(__dirname, "..", "..", "app", "reels.tsx"), "utf8");
  const watch = readFileSync(join(__dirname, "..", "..", "app", "watch.tsx"), "utf8");
  it("Reels: one tap is sound, two taps like an unliked reel", () => {
    expect(reels).toMatch(/<MediaTap[\s\S]*onSingle=\{onToggleMute\}[\s\S]*if \(!item\.viewerLiked\) onReact\(item, "like"\)/);
    expect(reels).not.toMatch(/onPress=\{onToggleMute\}\s*style=\{StyleSheet\.absoluteFill\}/);
  });
  it("Explore's watch page: one tap pauses, two taps like", () => {
    expect(watch).toMatch(/<MediaTap[\s\S]*onSingle=\{\(\) => setPaused\(\(p\) => !p\)\}[\s\S]*!post\.viewerLiked\) void like\(\)/);
  });
});
