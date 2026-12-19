import { describe, expect, it } from "vitest";

import { blurAmount, blurRadiusFor, compactFigure, interleave, lockedKindLabel, membershipChip, slidesOf, unlockLine } from "./exclusive-rules";

describe("blur strength — the creator's choice, as on the website", () => {
  it("named bands sit on their slider anchors; slider positions pass through; anything else is medium", () => {
    expect(blurAmount("light")).toBe(15);
    expect(blurAmount("medium")).toBe(50);
    expect(blurAmount("strong")).toBe(85);
    expect(blurAmount("b0")).toBe(0);
    expect(blurAmount("b100")).toBe(100);
    expect(blurAmount("b101")).toBe(50);
    expect(blurAmount(undefined)).toBe(50);
  });
  it("teeth: more blur on the slider is never less blur on screen", () => {
    expect(blurRadiusFor("strong")).toBeGreaterThan(blurRadiusFor("medium"));
    expect(blurRadiusFor("medium")).toBeGreaterThan(blurRadiusFor("light"));
    expect(blurRadiusFor("b0")).toBeGreaterThan(0);
  });
});

describe("a locked post's slides", () => {
  it("every item when the server sends them; else the single preview; else none", () => {
    const slides = [{ kind: "image" as const, blurUrl: "a" }, { kind: "video" as const, blurVideoUrl: "b" }];
    expect(slidesOf({ slides })).toBe(slides);
    expect(slidesOf({ blurVideoUrl: "v", blurUrl: "s" })).toEqual([{ kind: "video", blurUrl: "s", blurVideoUrl: "v" }]);
    expect(slidesOf({ blurUrl: "s" })).toEqual([{ kind: "image", blurUrl: "s", blurVideoUrl: undefined }]);
    // teeth: a public cover alone is never treated as a blurred slide
    expect(slidesOf({ coverUrl: "https://cdn/x.jpg" })).toEqual([]);
  });
});

describe("words", () => {
  it("the website's chip and unlock line", () => {
    expect(lockedKindLabel({ hasVideo: true, items: 1 })).toBe("Video");
    expect(lockedKindLabel({ hasVideo: true, items: 3 })).toBe("Video · 3 items");
    expect(lockedKindLabel({ hasVideo: false, items: 4 })).toBe("Photo set · 4");
    expect(lockedKindLabel({ hasVideo: false, items: 1 })).toBe("Photo");
    expect(unlockLine(12)).toBe("Subscribe to unlock all 12 posts");
    expect(unlockLine(1)).toBe("Subscribe to unlock it");
    expect(unlockLine(null)).toBe("Subscribe to unlock it");
    expect(unlockLine(12, true)).toBe("Ask the creator to unlock it");
  });
  it("real figures, shortened, never rounded up", () => {
    expect(compactFigure(999)).toBe("999");
    expect(compactFigure(12_490)).toBe("12.4K");
    expect(compactFigure(1_999_999)).toBe("1.9M");
  });
});

describe("the stream", () => {
  it("a locked card after every third post, the rest after the last", () => {
    const s = interleave([1, 2, 3, 4, 5, 6, 7], ["a", "b", "c"]);
    expect(s.map((e) => (e.kind === "post" ? e.post : e.card))).toEqual([1, 2, 3, "a", 4, 5, 6, "b", 7, "c"]);
    expect(interleave([], ["a"]).map((e) => e.kind)).toEqual(["locked"]);
    expect(interleave([1], []).map((e) => e.kind)).toEqual(["post"]);
  });
});

describe("membership chip", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  it("from the server's date only", () => {
    expect(membershipChip(undefined, now)).toBeNull();
    expect(membershipChip(null, now)).toEqual({ tone: "active", text: "Subscribed" });
    expect(membershipChip("2027-02-01T00:00:00Z", now)?.tone).toBe("active");
    expect(membershipChip("2026-12-21T00:00:00Z", now)?.tone).toBe("ending");
    // teeth: a date already past never claims access
    expect(membershipChip("2026-12-18T00:00:00Z", now)).toEqual({ tone: "ended", text: "Access ended" });
  });
});

describe("the Exclusive button on Profile", () => {
  it("is a lock, never a sparkle (owner, 2026-12-19)", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(__dirname, "../../app/(tabs)/profile.tsx"), "utf8");
    const button = src.slice(src.indexOf('accessibilityLabel="Exclusive"'), src.indexOf('accessibilityLabel="Exclusive"') + 600);
    expect(button).toContain('name="lock-closed-outline"');
    expect(button).not.toMatch(/sparkles/);
  });
});
