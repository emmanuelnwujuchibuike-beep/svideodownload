import { describe, expect, it } from "vitest";

import { checkLink, MESSAGES } from "./link-check";

describe("Scan & Rewatch link check", () => {
  it("treats blank input as empty", () => {
    expect(checkLink("   ").kind).toBe("empty");
  });

  it("refuses text that isn't a link", () => {
    expect(checkLink("hello world")).toEqual({
      kind: "invalid",
      message: MESSAGES.invalid,
    });
    expect(checkLink("ftp://example.com/a")).toMatchObject({ kind: "invalid" });
  });

  it("never offers to save from third-party platforms (guideline 5.2.3)", () => {
    for (const url of [
      "https://www.youtube.com/watch?v=abc",
      "youtu.be/abc",
      "https://www.tiktok.com/@a/video/1",
      "https://www.instagram.com/reel/x/",
      "https://vimeo.com/1",
      "https://soundcloud.com/a/b",
    ]) {
      const r = checkLink(url);
      expect(r.kind, url).toBe("third-party");
      expect(r).toMatchObject({ message: MESSAGES.thirdParty });
    }
  });

  it("does not treat a look-alike host as Frenz", () => {
    expect(checkLink("https://frenzsave.com.evil.example/p/1").kind).toBe(
      "third-party",
    );
    expect(checkLink("https://notfrenzsave.com/p/1").kind).toBe("third-party");
  });

  it("recognises Frenz's own links but says honestly that saving isn't available yet", () => {
    const r = checkLink("https://www.frenzsave.com/p/abc");
    expect(r).toMatchObject({
      kind: "frenz",
      available: false,
      message: MESSAGES.frenz,
    });
  });
});
