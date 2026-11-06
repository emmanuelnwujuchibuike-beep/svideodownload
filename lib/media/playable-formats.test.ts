import { describe, expect, it } from "vitest";

import type { MediaFormat } from "@/types";

import { BEST_FOR_THIS_PHONE, playableVideoFormats } from "./playable-formats";

const f = (o: Partial<MediaFormat>): MediaFormat =>
  ({ formatId: "x", kind: "video", label: "", ext: "mp4", resolution: null, fps: null, filesize: null, tbr: null, vcodec: null, acodec: "aac", directUrl: "https://cdn.test/v.mp4", ...o }) as MediaFormat;
const hd = f({ formatId: "tt-0", label: "HD · Best quality" });
const sd = f({ formatId: "tt-sd", label: "Fast · smaller file", vcodec: "h264" });
const audio = f({ formatId: "audio", kind: "audio" });

describe("the video choices a device is offered (owner, 2026-11-06)", () => {
  it("a phone that plays HEVC sees everything, unchanged", () => {
    expect(playableVideoFormats([hd, sd, audio], true, "tiktok").map((x) => [x.formatId, x.label])).toEqual([["tt-0", "HD · Best quality"], ["tt-sd", "Fast · smaller file"]]);
  });
  it("🔴 a phone that can't: no HEVC 'Best quality' that would play as sound only; the H.264 copy leads, named honestly", () => {
    expect(playableVideoFormats([hd, sd, audio], false, "tiktok").map((x) => [x.formatId, x.label])).toEqual([["tt-sd", BEST_FOR_THIS_PHONE]]);
  });
  it("an explicitly HEVC tier on any platform goes the same way", () => {
    const hevc = f({ formatId: "h1080", vcodec: "hevc" });
    const avc = f({ formatId: "h720", vcodec: "h264" });
    expect(playableVideoFormats([hevc, avc], false, "instagram").map((x) => x.formatId)).toEqual(["h720"]);
  });
  it("teeth: with no H.264 copy nothing is hidden (never an empty list)", () => {
    expect(playableVideoFormats([hd], false, "tiktok").map((x) => x.formatId)).toEqual(["tt-0"]);
  });
  it("carousel slides are never hidden or renamed", () => {
    const slide = f({ formatId: "live-0", vcodec: "h264", isSeparateItem: true, label: "Photo 1 · Live" });
    const out = playableVideoFormats([hd, sd, slide], false, "tiktok");
    expect(out.find((x) => x.formatId === "live-0")?.label).toBe("Photo 1 · Live");
  });
});
