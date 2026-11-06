import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import type { MediaFormat } from "@/types";

vi.mock("@/server/extractors", () => ({ getCachedMetadata: async () => null, getMetadata: async () => null }));

const { playableH264Sibling } = await import("./download-service");

/**
 * Owner, 2026-11-06: "When I download this link in the highest quality [it] plays only sound … make the highest quality
 * button only download the one that can play" — and "Don't turn on any slow low quality path that was off".
 */
const f = (o: Partial<MediaFormat>): MediaFormat =>
  ({ formatId: "x", kind: "video", label: "", ext: "mp4", resolution: null, fps: null, filesize: null, tbr: null, vcodec: null, acodec: "aac", directUrl: "https://cdn.test/v.mp4", ...o }) as MediaFormat;

describe("the playable copy for a device that can't decode HEVC", () => {
  const hd = f({ formatId: "tt-0", label: "HD · Best quality", vcodec: null });
  it("TikWM's shape: the HEVC HD tier has an H.264 'play' copy, and that is what the device gets", () => {
    const sd = f({ formatId: "tt-sd", vcodec: "h264", filesize: 29_725_525 });
    expect(playableH264Sibling([hd, sd, f({ formatId: "audio", kind: "audio", vcodec: null })], hd)?.formatId).toBe("tt-sd");
  });
  it("the tallest H.264 tier wins, then the higher bitrate", () => {
    const p576 = f({ formatId: "h576", vcodec: "h264", resolution: "576p", tbr: 900 });
    const p720 = f({ formatId: "h720", vcodec: "h264", resolution: "720p", tbr: 800 });
    const p720b = f({ formatId: "h720b", vcodec: "H264", resolution: "720p", tbr: 1200 });
    expect(playableH264Sibling([hd, p576, p720, p720b], hd)?.formatId).toBe("h720b");
  });
  it("teeth: never the picked format itself, never a carousel slide, never an audio track", () => {
    const slide = f({ formatId: "live-1", vcodec: "h264", isSeparateItem: true });
    const self = f({ formatId: "tt-0", vcodec: "h264" });
    expect(playableH264Sibling([self, slide, f({ formatId: "a", kind: "audio", vcodec: "h264" })], self)).toBeNull();
  });
  it("no H.264 copy: null, so the original goes as before (nothing slower is started)", () => {
    expect(playableH264Sibling([hd, f({ formatId: "vp9", vcodec: "vp9" })], hd)).toBeNull();
  });
});

describe("where it sits in resolveDownload", () => {
  const s = readFileSync(join(process.cwd(), "server/services/download-service.ts"), "utf8");
  const swap = s.indexOf("if (!caps.clientPlaysHevc && isHevcCodec(probed)) {");
  it("only for a device that said it can't play HEVC, and only for an HEVC file", () => {
    expect(swap).toBeGreaterThan(-1);
  });
  it("before the raw-HEVC path, so a sound-only file is never handed to that device first", () => {
    expect(swap).toBeLessThan(s.indexOf("const hevc = hevcDelivery(playsHevc, probed, heAac);"));
  });
  it("🔴 it proxies the copy byte for byte — no transcode is added on this path", () => {
    const block = s.slice(swap, s.indexOf("const hevc = hevcDelivery(playsHevc, probed, heAac);"));
    expect(block).toContain("await proxyDownload(playable)");
    expect(block).not.toMatch(/transcodeToH264|ffmpeg|spawn\(/);
  });
});
