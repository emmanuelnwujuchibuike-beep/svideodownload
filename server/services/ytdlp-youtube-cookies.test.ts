import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * owner 2026-12-04: https://youtu.be/ulV4rkX-ycA failed. yt-dlp's signed-in clients (used whenever a cookies file is
 * passed) refuse every made-for-kids YouTube video; the default clients play them. So YouTube is read without cookies
 * first, and retried with them only when that fails.
 */
const src = readFileSync("server/services/ytdlp-service.ts", "utf8");

describe("YouTube goes without cookies first", () => {
  it("cookieArgs leaves YouTube out unless that video needed cookies", () => {
    expect(src).toContain("if (url && isYouTubeUrl(url) && !youtubeNeedsCookies.has(youtubeKey(url))) return [];");
  });
  it("a failed cookie-less YouTube read is retried once with cookies, and remembered for the download", () => {
    expect(src).toContain('const withCookies = baseArgs.slice(0, -1).concat(["--cookies", cookiesFile, url]);');
    expect(src).toContain("youtubeNeedsCookies.add(youtubeKey(url));");
  });
  it("teeth: metadata and every download builder pass the URL, so a bare cookieArgs() cannot creep back in", () => {
    const outsideProbe = src.slice(0, src.indexOf("export async function probeExtraction")) + src.slice(src.indexOf("/** Builds the yt-dlp argv"));
    expect(outsideProbe).not.toMatch(/\.\.\.cookieArgs\(\)/);
  });
});
