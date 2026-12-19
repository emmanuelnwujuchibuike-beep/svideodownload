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

  it("a Frenz post link opens the post to save it (owner 2026-12-19: 'make users can also save Frenz post')", () => {
    expect(checkLink("https://www.frenzsave.com/p/abc")).toEqual({ kind: "frenz-post", url: "https://www.frenzsave.com/p/abc", postId: "abc", message: null });
    expect(checkLink("frenzsave.com/p/0b6c4c1e-9a1f-4c55-9b0e-1d2f3a4b5c6d/")).toMatchObject({ kind: "frenz-post", postId: "0b6c4c1e-9a1f-4c55-9b0e-1d2f3a4b5c6d" });
  });
  it("any other Frenz link is not a post: says so, saves nothing", () => {
    for (const l of ["https://frenzsave.com/u/ada", "https://frenzsave.com/p/", "https://frenzsave.com/p/a/b", "https://frenzsave.com/p/../x"]) {
      expect(checkLink(l)).toMatchObject({ kind: "frenz", message: MESSAGES.frenz });
    }
    // a look-alike host is never treated as Frenz
    expect(checkLink("https://frenzsave.com.evil.example/p/abc").kind).toBe("third-party");
  });
});
