import type { MediaFormat } from "@/types";

/**
 * The video choices a device should see (owner, 2026-11-06: "make the highest quality button only download the one that
 * can play and not promise a too high quality that doesn't show").
 *
 * A device that plays HEVC sees every choice, exactly as before. One that can't is not offered TikTok's HD tier when the
 * post has an H.264 copy: TikWM serves that tier as bytevc1/H.265, which plays as sound only there, and the download
 * would be the H.264 copy anyway (server/services/download-service.ts `playableH264Sibling`). That copy then leads the
 * list, named for what it is to this phone. Nothing is converted: every choice is a file that already exists.
 */
export const BEST_FOR_THIS_PHONE = "Best quality for this phone";

export function playableVideoFormats(formats: readonly MediaFormat[], playsHevc: boolean, platform?: string | null): MediaFormat[] {
  const videos = formats.filter((f) => f.kind === "video");
  if (playsHevc) return videos;
  const isHevc = (f: MediaFormat) => /hevc|h265|hvc1|hev1|bytevc1/i.test(f.vcodec ?? "") || (platform === "tiktok" && f.formatId === "tt-0" && !f.vcodec);
  const h264 = videos.filter((f) => (f.vcodec ?? "").toLowerCase() === "h264" && !f.isSeparateItem);
  if (!h264.length) return videos;
  const kept = videos.filter((f) => f.isSeparateItem || !isHevc(f));
  if (kept.length === videos.length) return videos;
  const first = kept.findIndex((f) => (f.vcodec ?? "").toLowerCase() === "h264" && !f.isSeparateItem);
  return kept.map((f, i) => (i === first ? { ...f, label: BEST_FOR_THIS_PHONE } : f));
}
