import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { copyFile, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { withDownloadSlot } from "@/lib/concurrency";
import { detectPlatform } from "@/lib/platforms";
import {
  recordProxyBytes,
  recordRequest,
  shouldUseProxy,
  ytdlpProxyArgs,
} from "@/server/proxy/proxy-manager";
import type { MediaFormat, MediaKind, VideoMetadata } from "@/types";

import { getOrProduce, type DownloadResult } from "./download-cache";

// Optional Netscape-format cookies (set YTDLP_COOKIES to the cookies.txt
// contents) — lets yt-dlp authenticate sign-in-walled sites like Instagram,
// Facebook and private/age-gated videos. Written once to a temp file.
let cookiesFile: string | null = null;
if (process.env.YTDLP_COOKIES) {
  try {
    const path = join(tmpdir(), "svd-cookies.txt");
    writeFileSync(path, process.env.YTDLP_COOKIES, "utf8");
    cookiesFile = path;
  } catch {
    cookiesFile = null;
  }
}
function cookieArgs(url?: string): string[] {
  if (!cookiesFile) return [];
  // YouTube goes WITHOUT cookies unless this exact video was seen to need them (youtubeCookieless below)
  if (url && isYouTubeUrl(url) && !youtubeNeedsCookies.has(youtubeKey(url))) return [];
  return ["--cookies", cookiesFile];
}

/*
  🔴 YOUTUBE WITHOUT COOKIES FIRST (owner, 2026-12-04: https://youtu.be/ulV4rkX-ycA "this link is failing").
  With a cookies file, yt-dlp switches YouTube to its signed-in clients (tv, web_safari) — and those answer "The page
  needs to be reloaded" / "Requested format is not available" for every MADE-FOR-KIDS video (measured with yt-dlp
  2026.11.23: Cocomelon, Baby Shark and the owner's link all fail with them, all succeed with the default clients). So a
  YouTube link is read WITHOUT cookies first; only when that fails is it tried again with them (an age-gated video), and
  that video's download then uses cookies too. Every other platform is unchanged.
*/
const youtubeNeedsCookies = new Set<string>();
function isYouTubeUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname.replace(/^(www|m|music)\./, "");
    return h === "youtube.com" || h === "youtu.be";
  } catch {
    return false;
  }
}
/** The video, whatever form its link takes (youtu.be/ID, watch?v=ID, shorts/ID) — so metadata and download agree. */
function youtubeKey(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith("youtu.be")) return u.pathname.split("/")[1] ?? url;
    return u.searchParams.get("v") ?? u.pathname.split("/").filter(Boolean).pop() ?? url;
  } catch {
    return url;
  }
}

/**
 * Thin, typed wrapper around the yt-dlp binary.
 *
 * Design notes:
 *  - All arguments are passed as an argv array to `spawn` (never a shell
 *    string) so user-supplied URLs cannot inject shell commands.
 *  - Metadata extraction is buffered (small JSON); downloads are streamed so
 *    we never hold an entire video in memory.
 *  - A hard timeout guards against hung extractions.
 */

const YTDLP_BIN = process.env.YTDLP_PATH || "yt-dlp";
const FFMPEG_PATH = process.env.FFMPEG_PATH;
const ARIA2C_PATH = process.env.ARIA2C_PATH;
const METADATA_TIMEOUT_MS = Number(process.env.YTDLP_TIMEOUT_MS || 25_000);
// Idle timeout: abort a download only after this many ms with NO progress
// output (a genuine hang). Long videos/audio that keep advancing are never cut
// off. Default 3 minutes of silence.
const DOWNLOAD_IDLE_TIMEOUT_MS = Number(
  process.env.YTDLP_DOWNLOAD_IDLE_TIMEOUT_MS || 180_000,
);
// Parallel fragment downloads for the native downloader (DASH/HLS speedup).
const CONCURRENT_FRAGMENTS = Math.max(
  1,
  Number(process.env.YTDLP_CONCURRENT_FRAGMENTS || 8),
);

/** Adds `--ffmpeg-location` when an explicit ffmpeg path is configured. */
function withFfmpeg(args: string[]): string[] {
  return FFMPEG_PATH ? ["--ffmpeg-location", FFMPEG_PATH, ...args] : args;
}

// aria2c is only enabled when explicitly opted in. Empirically it SPEEDS UP
// direct-CDN downloads (TikTok/Instagram) but SLOWS DOWN throttled sources like
// YouTube, whose servers penalise many parallel connections. The native
// parallel-fragment downloader is the safer, faster default for most traffic.
const USE_ARIA2C = !!ARIA2C_PATH && process.env.USE_ARIA2C === "true";

/**
 * Download-acceleration flags. Default: yt-dlp's native parallel-fragment
 * downloader. Opt-in: aria2c multi-connection downloader (set USE_ARIA2C=true).
 */
function accelArgs(): string[] {
  if (USE_ARIA2C) {
    return [
      "--downloader",
      ARIA2C_PATH!,
      "--downloader-args",
      "aria2c:-x8 -s8 -k1M --max-tries=2 --retry-wait=1",
    ];
  }
  return ["--concurrent-fragments", String(CONCURRENT_FRAGMENTS)];
}

export class YtDlpError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "EXTRACTION_FAILED"
      | "DOWNLOAD_FAILED"
      | "TIMEOUT"
      | "NOT_INSTALLED",
    public readonly stderr?: string,
  ) {
    super(message);
    this.name = "YtDlpError";
  }
}

/** Shape of the subset of yt-dlp's `-J` output that we consume. */
interface RawFormat {
  format_id?: string;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  height?: number;
  width?: number;
  fps?: number;
  tbr?: number;
  filesize?: number;
  filesize_approx?: number;
  format_note?: string;
  // Only read for playlist ENTRIES (Instagram Story slides) — see
  // `pickEntryMedia` below. Ordinary single-item extraction never touches
  // this: the download step re-invokes yt-dlp with a height/"best" selector
  // instead of a captured URL, so a stale CDN link is never at risk of being
  // served for those.
  url?: string;
}

interface RawInfo {
  id?: string;
  title?: string;
  description?: string;
  thumbnail?: string;
  duration?: number;
  uploader?: string;
  uploader_id?: string;
  channel?: string;
  creator?: string;
  upload_date?: string;
  view_count?: number;
  like_count?: number;
  webpage_url?: string;
  extractor_key?: string;
  formats?: RawFormat[];
  // Single-file extractors (Snapchat, Reddit, many simple sites) put the media
  // URL at the top level with NO `formats[]` array.
  url?: string;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  format_id?: string;
  height?: number;
  width?: number;
  fps?: number;
  tbr?: number;
  filesize?: number;
  filesize_approx?: number;
  // A tray-root Instagram Story URL (see `canonicalizeUrl`) resolves to a
  // PLAYLIST — one entry per slide — instead of a single item.
  _type?: string;
  entries?: RawInfo[];
}

function runYtDlp(
  args: string[],
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(YTDLP_BIN, args, { windowsHide: true });
    } catch {
      reject(new YtDlpError("yt-dlp binary not found", "NOT_INSTALLED"));
      return;
    }

    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new YtDlpError("yt-dlp timed out", "TIMEOUT"));
    }, timeoutMs);

    child.stdout.on("data", (c: Buffer) => stdout.push(c));
    child.stderr.on("data", (c: Buffer) => stderr.push(c));

    child.on("error", (err: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err.code === "ENOENT") {
        reject(new YtDlpError("yt-dlp binary not found", "NOT_INSTALLED"));
      } else {
        reject(new YtDlpError(err.message, "EXTRACTION_FAILED"));
      }
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const err = Buffer.concat(stderr).toString("utf8");
      if (code !== 0) {
        reject(
          new YtDlpError(
            "yt-dlp exited with a non-zero status",
            "EXTRACTION_FAILED",
            err,
          ),
        );
        return;
      }
      resolve({ stdout: Buffer.concat(stdout).toString("utf8"), stderr: err });
    });
  });
}

/**
 * Maps yt-dlp's raw formats into clean, height-based quality tiers.
 *
 * The `formatId` we expose is a *download selector* — a height (e.g. "1080")
 * for video, or "audio" for audio — NOT a raw yt-dlp format id. This makes the
 * download step robust: yt-dlp resolves the best mp4-native streams at (or
 * below) that height itself, so we never accidentally append a second audio
 * track to an already-progressive format.
 */
const MP3_AUDIO: MediaFormat = {
  formatId: "audio",
  kind: "audio",
  label: "MP3 audio",
  ext: "mp3",
  resolution: null,
  fps: null,
  filesize: null,
  tbr: null,
  vcodec: null,
  acodec: null,
};

/**
 * Single-file extractors (Snapchat, Reddit, many simple sites) return one media
 * URL at the top level with no `formats[]`. Synthesize a video (+ audio) tier so
 * we still offer a download instead of "No downloadable media found".
 */
function mapSingleFile(info: RawInfo): MediaFormat[] {
  const size = info.filesize ?? info.filesize_approx ?? null;

  // Explicitly audio-only.
  if (info.vcodec === "none" && info.acodec && info.acodec !== "none") {
    return [MP3_AUDIO];
  }

  const video: MediaFormat = info.height
    ? {
        formatId: String(info.height),
        kind: "video",
        label: `${shortSide(info.width, info.height)}p`,
        ext: "mp4",
        resolution: `${shortSide(info.width, info.height)}p`,
        fps: info.fps ?? null,
        filesize: size,
        tbr: info.tbr ?? null,
        vcodec: null,
        acodec: null,
      }
    : {
        formatId: "best",
        kind: "video",
        label: "Best quality",
        ext: "mp4",
        resolution: null,
        fps: info.fps ?? null,
        filesize: size,
        tbr: info.tbr ?? null,
        vcodec: null,
        acodec: null,
      };

  // Assume the file carries audio unless yt-dlp says otherwise.
  const audio = info.acodec === "none" ? [] : [MP3_AUDIO];
  return [video, ...audio];
}

/** Consumer-standard quality tiers. Raw heights snap to the nearest of these so
 *  the card shows clean, correct labels (e.g. 1072p → "1080p") and never lists
 *  two near-duplicate heights as separate options. */
const STD_TIERS = [4320, 2160, 1440, 1080, 720, 480, 360, 240, 144] as const;

/**
 * The side a quality is NAMED by: the SHORT one — "1080p" is a 1920×1080 landscape AND a 1080×1920 portrait reel.
 * 🔴 Naming by height called every portrait 1080×1920 Instagram reel "2160p" (4K) and its 720×1280 rendition "1440p"
 * (measured on production, 2026-10-30): a quality the file does not have (owner: "TikTok/Instagram download in low
 * quality even if I select high quality" — the file was the best there is; the label promised more). The tier's ID stays
 * its height, which is what the download selector filters on (`height<=…`), so only the words change.
 */
function shortSide(width: number | null | undefined, height: number): number {
  return width && width > 0 ? Math.min(width, height) : height;
}

function snapTier(height: number): number {
  let best: number = STD_TIERS[0];
  let bestDelta = Infinity;
  for (const t of STD_TIERS) {
    const d = Math.abs(t - height);
    if (d < bestDelta) {
      bestDelta = d;
      best = t;
    }
  }
  return best;
}

/**
 * A consistent size estimate for a tier. yt-dlp's per-format `filesize`/
 * `filesize_approx` is often missing or wrong (a low tier can even report more
 * than a high one), so when we know the duration we derive size from the total
 * bitrate — which scales correctly with quality. Falls back to the reported
 * size otherwise. Returns bytes (or null when nothing is known).
 */
function estimateSize(tbrKbps: number, reported: number | null, durationSec: number | null): number | null {
  if (durationSec && durationSec > 0 && tbrKbps > 0) {
    return Math.round((tbrKbps * 1000 / 8) * durationSec);
  }
  return reported;
}

/** How many quality options we ever surface — keep the picker tight and clean. */
const MAX_VIDEO_TIERS = 4;

/** Exported for its test (ytdlp-format-labels.test.ts). */
export function mapFormats(info: RawInfo): MediaFormat[] {
  const raw = info.formats;
  if (!raw?.length) {
    return info.url ? mapSingleFile(info) : [];
  }

  // Collapse video formats into ONE entry per standard quality tier, preferring
  // the variant with the highest bitrate so the displayed size is representative.
  // Snapping raw heights to standard tiers dedupes near-duplicates (1072 & 1080)
  // and keeps labels clean/correct. The tier KEY is the height (the selector's filter);
  // its NAME is the short side (shortSide above).
  const byTier = new Map<number, { fps: number | null; tbr: number; filesize: number | null; short: number }>();
  let hasAnyAudio = false;
  // Some platforms (Instagram, Facebook, X) return video formats WITHOUT a
  // height. We must still offer a video option for those, or the UI would only
  // show audio. Track the best such heightless video as a fallback "Best" tier.
  let bestHeightless: { tbr: number; filesize: number | null } | null = null;

  for (const f of raw) {
    const isStoryboard = f.ext === "mhtml" || /storyboard/i.test(f.format_note || "");
    // A format is video if it has a real video codec OR (commonly on Instagram/
    // Facebook) it carries a height/width but yt-dlp left vcodec unknown. Only an
    // explicit vcodec:"none" (or a storyboard) is treated as non-video — without
    // this, posts whose only video streams have an unknown codec showed audio-only.
    const hasVideo =
      !isStoryboard &&
      f.vcodec !== "none" &&
      (!!f.vcodec || !!f.height || !!f.width);
    const hasAudio = !!f.acodec && f.acodec !== "none";
    if (hasAudio) hasAnyAudio = true;
    if (!hasVideo) continue;

    const size = f.filesize ?? f.filesize_approx ?? null;
    const tbr = f.tbr ?? 0;

    if (f.height) {
      const tier = snapTier(f.height);
      const existing = byTier.get(tier);
      if (!existing || tbr > existing.tbr) {
        byTier.set(tier, { fps: f.fps ?? null, tbr, filesize: size, short: shortSide(f.width, f.height) });
      }
    } else if (!bestHeightless || tbr > bestHeightless.tbr) {
      bestHeightless = { tbr, filesize: size };
    }
  }

  const durationSec = typeof info.duration === "number" ? info.duration : null;

  // Highest quality first, capped to a tight set of options.
  const tiers = [...byTier.entries()]
    .sort((a, b) => b[0] - a[0])
    .slice(0, MAX_VIDEO_TIERS)
    .map(([tier, meta]) => ({
      tier,
      named: snapTier(meta.short),
      fps: meta.fps,
      tbr: meta.tbr || null,
      size: estimateSize(meta.tbr, meta.filesize, durationSec),
    }));

  // Enforce monotonic sizes: a lower quality must never display a bigger size
  // than a higher one (yt-dlp sometimes reports exactly that).
  for (let i = 1; i < tiers.length; i++) {
    const prevTier = tiers[i - 1];
    const curTier = tiers[i];
    if (!prevTier || !curTier) continue;
    if (prevTier.size != null && curTier.size != null && curTier.size > prevTier.size) {
      curTier.size = prevTier.size;
    }
  }

  let video: MediaFormat[] = tiers.map((t) => ({
    formatId: String(t.tier),
    kind: "video" as const,
    label: `${t.named}p`,
    ext: "mp4",
    resolution: `${t.named}p`,
    fps: t.fps,
    filesize: t.size,
    tbr: t.tbr,
    vcodec: null,
    acodec: null,
  }));

  // No height-tagged video tiers but a video stream exists → offer "Best".
  if (video.length === 0 && bestHeightless) {
    video = [
      {
        formatId: "best",
        kind: "video",
        label: "Best quality",
        ext: "mp4",
        resolution: null,
        fps: null,
        filesize: estimateSize(bestHeightless.tbr, bestHeightless.filesize, durationSec),
        tbr: bestHeightless.tbr || null,
        vcodec: null,
        acodec: null,
      },
    ];
  }

  // A single, predictable MP3 audio option (server transcodes to MP3).
  const audio: MediaFormat[] = hasAnyAudio ? [MP3_AUDIO] : [];

  return [...video, ...audio];
}

/** Headers Instagram's CDN accepts for a signed media URL captured at extraction
 *  time — mirrors the header shape already proven working for Instagram direct
 *  URLs elsewhere in this codebase (apify-instagram.ts, the disabled custom
 *  extractor). No cookies/session needed: the signature is IN the URL. */
const IG_DIRECT_HEADERS = { "User-Agent": "Mozilla/5.0", Referer: "https://www.instagram.com/" };

/**
 * Picks the single best real media URL out of ONE playlist entry (one
 * Instagram Story slide). Unlike `mapFormats` above — which builds a
 * multi-tier quality LADDER re-resolved by yt-dlp at download time — a story
 * slide is downloaded straight from the URL captured HERE (see
 * `mapPlaylistFormats`), because a second yt-dlp call against the tray-root
 * URL has no way to say "give me slide 3 again". So this returns one URL, not
 * a ladder, same as `tryStorySlides` does for Facebook Stories.
 */
function pickEntryMedia(entry: RawInfo): { url: string; height: number | null; ext: string } | null {
  let best: RawFormat | null = null;
  for (const f of entry.formats ?? []) {
    if (!f.url) continue;
    const isStoryboard = f.ext === "mhtml" || /storyboard/i.test(f.format_note || "");
    const hasVideo = !isStoryboard && f.vcodec !== "none" && (!!f.vcodec || !!f.height || !!f.width);
    if (!hasVideo) continue;
    if (!best || (f.height ?? 0) > (best.height ?? 0)) best = f;
  }
  if (best?.url) return { url: best.url, height: best.height ?? null, ext: best.ext || "mp4" };
  // Single-file shape: the entry itself carries the URL directly, no formats[].
  if (entry.url && entry.vcodec !== "none") {
    return { url: entry.url, height: entry.height ?? null, ext: entry.ext || "mp4" };
  }
  return null;
}

/**
 * One MediaFormat per Story slide yt-dlp resolved. A slide yt-dlp couldn't
 * extract (historically: photo-only story frames — yt-dlp's Instagram support
 * is video-first) is silently skipped rather than failing the whole story,
 * same undercount-over-corrupt trade-off `tryStorySlides` documents for
 * Facebook.
 */
function mapPlaylistFormats(entries: RawInfo[]): MediaFormat[] {
  const formats: MediaFormat[] = [];
  entries.forEach((entry, i) => {
    const media = pickEntryMedia(entry);
    if (!media) return;
    formats.push({
      formatId: `ig-story-${i}`,
      kind: "video",
      label: `Story ${i + 1}`,
      ext: media.ext,
      resolution: media.height ? `${media.height}p` : null,
      fps: null,
      filesize: null,
      tbr: null,
      vcodec: "h264",
      acodec: "aac",
      directUrl: media.url,
      httpHeaders: IG_DIRECT_HEADERS,
      isSeparateItem: true,
    });
  });
  return formats;
}

/**
 * Best-quality width/height pair for the whole video — the SAME "highest
 * available" tier the format picker already surfaces (`mapFormats`), just
 * carrying the actual pixel dimensions rather than a height-only label, so
 * the feed can size a reposted post's media box correctly from the first
 * paint (owner, 2026-08-17 — see `VideoMetadata.width`'s doc comment).
 * Single-file extractors (Snapchat, Reddit, etc.) usually put dimensions at
 * the TOP level with no `formats[]` at all; multi-format extractors need the
 * highest-resolution format that reports both.
 */
function pickDimensions(info: RawInfo): { width: number | null; height: number | null } {
  if (info.width && info.height) return { width: info.width, height: info.height };
  let best: { width: number; height: number; tbr: number } | null = null;
  for (const f of info.formats ?? []) {
    if (!f.width || !f.height) continue;
    const tbr = f.tbr ?? 0;
    if (!best || f.height > best.height || (f.height === best.height && tbr > best.tbr)) {
      best = { width: f.width, height: f.height, tbr };
    }
  }
  return best ? { width: best.width, height: best.height } : { width: null, height: null };
}

const PINTEREST_IMAGE_HEADERS = { "User-Agent": "Mozilla/5.0", Referer: "https://www.pinterest.com/" };

/**
 * Pinterest video pins ALSO offer their cover image as its own downloadable
 * format, not just as a no-video fallback (owner, 2026-08-25: "pinterest...
 * video to image").
 *
 * Scoped to Pinterest specifically rather than added for every platform:
 * Pinterest's thumbnail IS the pin's own original artwork (often the whole
 * point of the pin), unlike a TikTok/Instagram video's thumbnail, which is
 * just an auto-picked preview frame nobody would want as a separate download.
 * yt-dlp already resolves Pinterest's `thumbnail` to the `/originals/` (full
 * resolution) CDN URL — see the direct-URL fast path via `directUrl`, no
 * yt-dlp re-invocation needed to fetch it.
 */
function pinterestImageFormat(info: RawInfo, platformId: string): MediaFormat | null {
  if (platformId !== "pinterest" || !info.thumbnail) return null;
  const ext = /\.png(?:$|\?)/i.test(info.thumbnail) ? "png" : /\.webp(?:$|\?)/i.test(info.thumbnail) ? "webp" : "jpg";
  return {
    formatId: "pin-image",
    kind: "image",
    label: "Photo",
    ext,
    resolution: null,
    fps: null,
    filesize: null,
    tbr: null,
    vcodec: null,
    acodec: null,
    directUrl: info.thumbnail,
    httpHeaders: PINTEREST_IMAGE_HEADERS,
  };
}

function mapInfo(info: RawInfo, sourceUrl: string): VideoMetadata {
  const platform = detectPlatform(sourceUrl);
  const entries = info._type === "playlist" ? info.entries : undefined;
  const isPlaylist = !!entries?.length;
  // Playlists (Instagram Story trays) are several distinct slides, each
  // potentially its own shape — no single width/height represents them all.
  const dims = isPlaylist ? { width: null, height: null } : pickDimensions(info);
  const formats = isPlaylist ? mapPlaylistFormats(entries!) : mapFormats(info);
  const imageFormat = isPlaylist ? null : pinterestImageFormat(info, platform.id);
  if (imageFormat) formats.push(imageFormat);
  return {
    id: info.id || crypto.randomUUID(),
    platform: platform.id,
    platformName: platform.name,
    sourceUrl,
    title: info.title?.trim() || (isPlaylist ? "Instagram Story" : "Untitled"),
    description: info.description?.trim() || null,
    thumbnail: info.thumbnail || (isPlaylist ? (entries!.find((e) => e.thumbnail)?.thumbnail ?? null) : null),
    durationSeconds: isPlaylist ? null : (info.duration ?? null),
    creator: info.uploader || info.channel || info.creator || null,
    // 2026-12-10: History searches by @username too (yt-dlp names no profile picture: the viewer shows a person icon)
    creatorHandle: typeof info.uploader_id === "string" && !/^\d+$/.test(info.uploader_id) ? info.uploader_id.replace(/^@/, "") : null,
    uploadDate: info.upload_date
      ? `${info.upload_date.slice(0, 4)}-${info.upload_date.slice(4, 6)}-${info.upload_date.slice(6, 8)}`
      : null,
    viewCount: info.view_count ?? null,
    likeCount: info.like_count ?? null,
    webpageUrl: info.webpage_url || sourceUrl,
    formats,
    extractor: "ytdlp",
    width: dims.width,
    height: dims.height,
  };
}

function parseMetadata(stdout: string, url: string): VideoMetadata {
  let info: RawInfo;
  try {
    info = JSON.parse(stdout) as RawInfo;
  } catch {
    throw new YtDlpError("Could not parse extractor output", "EXTRACTION_FAILED");
  }
  return mapInfo(info, url);
}

/**
 * Resolves share/short links to their canonical URL so the right extractor runs:
 *  - Snapchat `/t/<code>` (only `/spotlight/` matches the dedicated extractor)
 *  - Pinterest `pin.it/<code>` (redirects to pinterest.com/pin/<id>)
 */
const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) " +
  "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile Safari/604.1";

async function canonicalizeUrl(url: string): Promise<string> {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");

    // Snapchat: resolve /t/ share links, then normalize any spotlight URL
    // (e.g. /@user/spotlight/<id>?query) to the clean /spotlight/<id> form that
    // yt-dlp's Spotlight extractor matches.
    if (host === "snapchat.com") {
      let resolved = url;
      if (u.pathname.startsWith("/t/")) {
        const res = await fetch(url, { redirect: "follow", headers: { "User-Agent": MOBILE_UA } });
        resolved = res.url || url;
      }
      const spot = resolved.match(/\/spotlight\/([A-Za-z0-9_-]+)/);
      if (spot) return `https://www.snapchat.com/spotlight/${spot[1]}`;
      if (resolved !== url) return resolved;
    }

    // Pinterest pin.it → resolve, then strip to a clean /pin/<id>/ URL (yt-dlp
    // chokes on the /sent/?invite_code=... suffix the share link expands to).
    if (host === "pin.it") {
      const res = await fetch(url, { redirect: "follow", headers: { "User-Agent": MOBILE_UA } });
      const m = (res.url || "").match(/\/pin\/(\d+)/);
      if (m) return `https://www.pinterest.com/pin/${m[1]}/`;
      if (res.url && res.url !== url) return res.url;
    }
    if (host === "pinterest.com") {
      const m = u.pathname.match(/\/pin\/(\d+)/);
      if (m) return `https://www.pinterest.com/pin/${m[1]}/`;
    }

    /*
      🔴 INSTAGRAM STORIES: drop the specific item id, keep only the username
      (owner, 2026-08-17: "it only fetch a random single wrong file... and is
      suppose to fetch all posts on the story").

      A copied story link points at ONE item (`/stories/<user>/<id>/`).
      yt-dlp's story extractor fetches the user's whole current tray and then
      tries to MATCH `<id>` against it to return just that one — a match that
      has proven unreliable (wrong item back), and even when it works it
      discards every other slide. The bare tray root (`/stories/<user>/`) has
      no id to match, so the extractor has no single-item path to take and
      always hands back the FULL tray as a playlist; `mapInfo` below turns
      every entry in it into its own downloadable format, the same way
      `tryStorySlides` already does for Facebook Stories. `/stories/highlights/
      <id>/` is excluded — a Highlight is a curated collection identified BY
      that id, not an ephemeral tray with a root to fall back to.
    */
    if (host === "instagram.com" || host === "instagr.am") {
      const m = u.pathname.match(/^\/stories\/([^/]+)\//);
      if (m && m[1] !== "highlights") {
        return `https://www.instagram.com/stories/${m[1]}/`;
      }
    }
  } catch {
    /* fall through to original url */
  }
  return url;
}

/**
 * Extracts metadata for a URL. Uses the residential proxy only when this call is
 * a *forced proxy retry* (the registry re-runs extraction under the proxy after
 * a direct failure for a proxy-eligible platform). The eventual video download
 * stays direct, so proxy bandwidth is minimal.
 */
export async function extractMetadata(url: string): Promise<VideoMetadata> {
  url = await canonicalizeUrl(url);
  // An Instagram Story tray root (see canonicalizeUrl) IS the playlist we
  // want in full — `--no-playlist` must not be there to trim it back down.
  const isIgStoryTray = /^https:\/\/www\.instagram\.com\/stories\/[^/]+\/$/.test(url);
  const baseArgs = [
    "-J",
    ...(isIgStoryTray ? [] : ["--no-playlist"]),
    "--no-warnings",
    "--no-call-home",
    "--socket-timeout",
    "15",
    ...cookieArgs(url),
    url,
  ];
  const platform = detectPlatform(url).id;
  const useProxy = await shouldUseProxy(platform, 0); // true only when forced

  let stdout: string;
  try {
    ({ stdout } = await runYtDlp(useProxy ? [...ytdlpProxyArgs(), ...baseArgs] : baseArgs, METADATA_TIMEOUT_MS));
  } catch (err) {
    // a YouTube video read without cookies that failed: once more WITH them (an age-gated one), and remember it
    if (!cookiesFile || !isYouTubeUrl(url) || youtubeNeedsCookies.has(youtubeKey(url))) throw err;
    const withCookies = baseArgs.slice(0, -1).concat(["--cookies", cookiesFile, url]);
    ({ stdout } = await runYtDlp(useProxy ? [...ytdlpProxyArgs(), ...withCookies] : withCookies, METADATA_TIMEOUT_MS));
    youtubeNeedsCookies.add(youtubeKey(url));
  }
  await recordRequest(useProxy);
  if (useProxy) await recordProxyBytes(platform, 300_000);
  return parseMetadata(stdout, url);
}

/**
 * Diagnostic probe (admin/secret only): runs yt-dlp twice — direct, then via the
 * proxy — and returns a redacted summary (NO media URLs/tokens) so we can see
 * why a platform yields zero formats.
 */
export async function probeExtraction(url: string): Promise<unknown> {
  url = await canonicalizeUrl(url);
  const platform = detectPlatform(url).id;
  const baseArgs = [
    "-J",
    "--no-playlist",
    "--no-warnings",
    "--no-call-home",
    "--socket-timeout",
    "15",
    ...cookieArgs(),
    url,
  ];

  async function attempt(useProxy: boolean) {
    try {
      const { stdout } = await runYtDlp(
        useProxy ? [...ytdlpProxyArgs(), ...baseArgs] : baseArgs,
        METADATA_TIMEOUT_MS,
      );
      const info = JSON.parse(stdout) as RawInfo & { _type?: string; entries?: unknown[] };
      const fmts = info.formats ?? [];
      return {
        ok: true,
        extractor: info.extractor_key,
        type: info._type ?? "video",
        hasTopLevelUrl: !!info.url,
        topLevel: info.url
          ? { ext: info.ext, vcodec: info.vcodec, acodec: info.acodec, height: info.height }
          : null,
        isPlaylist: Array.isArray(info.entries),
        entryCount: Array.isArray(info.entries) ? info.entries.length : 0,
        formatCount: fmts.length,
        sampleFormats: fmts.slice(0, 6).map((f) => ({
          ext: f.ext,
          vcodec: f.vcodec,
          acodec: f.acodec,
          height: f.height,
          note: f.format_note,
        })),
        title: info.title?.slice(0, 80),
      };
    } catch (err) {
      return {
        ok: false,
        code: err instanceof YtDlpError ? err.code : "ERR",
        stderr: (err instanceof YtDlpError ? err.stderr : String(err))?.slice(-600),
      };
    }
  }

  return {
    platform,
    cookiesConfigured: !!cookiesFile,
    direct: await attempt(false),
    proxy: await attempt(true),
  };
}

/** Builds the yt-dlp argv + container metadata for a requested download. */
function buildDownloadArgs(
  url: string,
  formatId: string,
  kind: MediaKind,
  outputTemplate: string,
): { args: string[]; ext: string; contentType: string } {
  if (kind === "audio") {
    // Transcode to MP3 — predictable and universally playable.
    return {
      ext: "mp3",
      contentType: "audio/mpeg",
      args: withFfmpeg([
        ...accelArgs(),
        ...cookieArgs(url),
        "-f",
        "bestaudio/best",
        "-x",
        "--audio-format",
        "mp3",
        "--audio-quality",
        "0",
        "-o",
        outputTemplate,
        "--newline",
        "--retries",
        "3",
        "--fragment-retries",
        "5",
        "--no-playlist",
        "--no-warnings",
        url,
      ]),
    };
  }

  // `formatId` is a height tier ("1080", "720", …) or "best". We select the best
  // mp4-native streams AT the requested height and merge them (h264+m4a so
  // ffmpeg STREAM-COPIES rather than re-encodes). Speed comes from the parallel
  // downloader (aria2c / concurrent fragments), not from downgrading quality —
  // so a 1080p request always yields true 1080p, never a smaller progressive.
  // Where a single-file progressive already exists at the exact height, yt-dlp
  // uses it (no merge). "best" is capped at 1080p to avoid multi-GB 4K files.
  const height = formatId === "best" ? 1080 : parseInt(formatId, 10) || 1080;
  // Order matters. We PREFER H.264 (avc1) — plays everywhere, no transcode — and
  // explicitly AVOID AV1 (av01): our ffmpeg can't decode it, so re-encoding to
  // H.264 fails. VP9 is fine (ffmpeg decodes it, then we transcode). Every rung
  // that picks a single format requires a video codec ([vcodec!=none]) so a
  // video request never resolves to audio.
  const no01 = "[vcodec!*=av01]";
  const h = height;
  const selector =
    // 1) H.264 from separate streams (best quality, plays everywhere, no transcode)
    `bestvideo[height<=${h}][vcodec^=avc1]+bestaudio[ext=m4a]/` +
    `bestvideo[height<=${h}][vcodec^=avc1]+bestaudio/` +
    `best[height<=${h}][vcodec^=avc1]/` +
    // 2) H.264 PROGRESSIVE (combined mp4 with audio) — Instagram/Facebook only
    //    expose H.264 here; preferring it avoids a VP9 transcode that the worker
    //    ffmpeg may not support. Slightly lower res, but it actually plays on iOS.
    `best[height<=${h}][ext=mp4][acodec!=none][vcodec!=none]/` +
    `best[ext=mp4][acodec!=none][vcodec!=none]/` +
    // 3) VP9 / other (needs transcode; never AV1, which we can't decode)
    `bestvideo[height<=${h}][ext=mp4]${no01}+bestaudio[ext=m4a]/` +
    `bestvideo[height<=${h}]${no01}+bestaudio/` +
    `best[height<=${h}][vcodec!=none]${no01}/` +
    // 4) last resort
    `bestvideo${no01}+bestaudio/best[vcodec!=none]${no01}/best`;

  return {
    ext: "mp4",
    contentType: "video/mp4",
    args: withFfmpeg([
      ...accelArgs(),
      ...cookieArgs(url),
      "-f",
      selector,
      "--merge-output-format",
      "mp4",
      "-o",
      outputTemplate,
      "--newline",
      "--retries",
      "3",
      "--fragment-retries",
      "5",
      "--no-playlist",
      "--no-warnings",
      url,
    ]),
  };
}

function runDownloadProcess(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(YTDLP_BIN, args, { windowsHide: true });
    } catch {
      reject(new YtDlpError("yt-dlp binary not found", "NOT_INSTALLED"));
      return;
    }

    const stderr: Buffer[] = [];
    let settled = false;

    // Inactivity (idle) timeout rather than a hard wall: a long video or audio
    // can take many minutes to download/transcode and that's fine — we only
    // abort if the process produces NO output for DOWNLOAD_IDLE_TIMEOUT_MS,
    // which indicates a genuine hang. The timer is reset on every progress
    // chunk, so arbitrarily long downloads succeed as long as they advance.
    let idleTimer: NodeJS.Timeout;
    const resetIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill("SIGKILL");
        reject(new YtDlpError("download stalled", "TIMEOUT"));
      }, DOWNLOAD_IDLE_TIMEOUT_MS);
    };
    resetIdle();

    child.stderr.on("data", (c: Buffer) => {
      // Cap retained stderr so a very long, chatty download can't grow memory.
      if (stderr.length < 200) stderr.push(c);
      resetIdle();
    });
    child.stdout?.on("data", resetIdle);

    child.on("error", (err: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(idleTimer);
      reject(
        err.code === "ENOENT"
          ? new YtDlpError("yt-dlp binary not found", "NOT_INSTALLED")
          : new YtDlpError(err.message, "DOWNLOAD_FAILED"),
      );
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(idleTimer);
      if (code === 0) resolve();
      else
        reject(
          new YtDlpError(
            "yt-dlp download failed",
            "DOWNLOAD_FAILED",
            Buffer.concat(stderr).toString("utf8"),
          ),
        );
    });
  });
}

/** Replaces the `-o` output template in an arg list. */
function withOutputTemplate(args: string[], template: string): string[] {
  const out = [...args];
  const i = out.indexOf("-o");
  if (i !== -1 && i + 1 < out.length) out[i + 1] = template;
  return out;
}

/** Moves a file, falling back to copy+unlink across filesystems (EXDEV). */
async function moveFile(from: string, to: string): Promise<void> {
  try {
    await rename(from, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EXDEV") {
      await copyFile(from, to);
      await rm(from, { force: true });
    } else {
      throw err;
    }
  }
}

/**
 * Returns the file's first video stream codec ("h264", "vp9", "av1"…) using
 * ffmpeg itself (which is always present, unlike ffprobe in static builds).
 * `ffmpeg -i <file>` prints stream info to stderr and exits non-zero — we just
 * parse the "Video: <codec>" line.
 */
function videoCodec(filePath: string): Promise<string | null> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(FFMPEG_PATH || "ffmpeg", ["-hide_banner", "-i", filePath], {
        windowsHide: true,
      });
    } catch {
      resolve(null);
      return;
    }
    let err = "";
    child.stderr?.on("data", (c: Buffer) => (err += c.toString()));
    child.on("error", () => resolve(null));
    child.on("close", () => {
      const m = err.match(/Video:\s*([a-z0-9]+)/i);
      resolve(m ? m[1]!.toLowerCase() : null);
    });
  });
}

/** Transcodes a file's video to H.264 (copying AAC audio) into `out`. */
function transcodeFileToH264(src: string, out: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // Cap threads: x264 otherwise spawns one thread per host core (60+ on the
    // build host), and each thread's lookahead buffers blow past the worker
    // container's memory limit → the process is OOM-killed mid-encode. A small
    // fixed pool keeps memory bounded and still transcodes a reel in seconds.
    const threads = process.env.FFMPEG_THREADS || "2";
    const args = [
      "-threads", threads,
      "-i", src,
      // Require a real video stream — an audio-only input must fail here, not
      // ship as an audio-only "video" (audio stays optional).
      "-map", "0:v:0",
      "-map", "0:a:0?",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
      "-threads", threads,
      "-x264-params", `threads=${threads}:lookahead-threads=1`,
      "-c:a", "aac", "-b:a", "128k",
      "-max_muxing_queue_size", "1024",
      "-movflags", "+faststart", "-y", out,
    ];
    const child = spawn(FFMPEG_PATH || "ffmpeg", args, { windowsHide: true });
    let err = "";
    child.stderr?.on("data", (c: Buffer) => {
      err += c.toString();
      if (err.length > 8000) err = err.slice(-8000);
    });
    child.on("error", (e: Error) => reject(new YtDlpError(`spawn: ${e.message}`, "DOWNLOAD_FAILED")));
    child.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(
            // Keep the lines that mention the real failure (codec/decoder/error).
            new YtDlpError(
              `recode rc=${code}: ${err.split("\n").filter((l) => /error|fail|not found|invalid|codec|decoder|encoder|permission|no such/i.test(l)).slice(-6).join(" | ").slice(-500) || err.slice(-300)}`,
              "DOWNLOAD_FAILED",
            ),
          ),
    );
  });
}

/**
 * Guarantees a universally-playable H.264 mp4: VP9/AV1/HEVC video (common on
 * Instagram & Facebook, and occasionally selected here for other platforms)
 * plays as audio-only with no picture on iOS/Safari (VP9/AV1) or on Chrome/
 * Android/Windows (HEVC), so anything that isn't already genuine H.264 is
 * transcoded. H.264 files pass through untouched (no re-encode).
 */
async function ensureH264(filePath: string, dir: string): Promise<string> {
  if (!filePath.endsWith(".mp4")) return filePath; // audio/other — leave as-is
  const codec = (await videoCodec(filePath))?.toLowerCase();
  if (!codec || codec === "h264") return filePath;
  const out = join(dir, "h264.mp4");
  try {
    await withDownloadSlot(() => transcodeFileToH264(filePath, out));
    _lastTranscode = { ok: true, codec, error: null, at: Date.now() };
    return out;
  } catch (e) {
    // Transcode failed (e.g. ffmpeg can't decode this codec) — serve the
    // original file rather than failing the whole download with a tiny error.
    // It still plays on Android/desktop; only iOS struggles with VP9/AV1.
    _lastTranscode = {
      ok: false,
      codec,
      error: (e instanceof Error ? e.message : String(e)).slice(-500),
      at: Date.now(),
    };
    return filePath;
  }
}

/** Last transcode attempt — surfaced via the admin debug route for diagnosis. */
let _lastTranscode: { ok: boolean; codec: string | null; error: string | null; at: number } | null =
  null;
export function lastTranscode() {
  return _lastTranscode;
}

/**
 * Runs yt-dlp into its OWN temp dir (so the merged output can be located by the
 * `media.*` name), then moves the finished file to `finalPath`. The temp dir is
 * always removed afterwards.
 */
async function produceTo(baseArgs: string[], finalPath: string): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "svd-"));
  try {
    const args = withOutputTemplate(baseArgs, join(dir, "media.%(ext)s"));
    // Hold a global concurrency slot only for the expensive extraction/merge,
    // so cache hits and coalesced waiters never occupy a slot.
    await withDownloadSlot(() => runDownloadProcess(args));

    const entries = await readdir(dir);
    const fileName = entries.find((e) => e.startsWith("media."));
    if (!fileName) {
      throw new YtDlpError("no output produced", "DOWNLOAD_FAILED");
    }
    const ready = await ensureH264(join(dir, fileName), dir);
    await moveFile(ready, finalPath);
  } finally {
    void rm(dir, { recursive: true, force: true });
  }
}

/**
 * Prepares a download. Identical (url, format, kind) requests are de-duplicated
 * via the download cache: the first request produces the file once, and every
 * concurrent/subsequent request is served straight from disk (near-instant).
 */
export async function prepareDownload(
  url: string,
  formatId: string,
  kind: MediaKind,
): Promise<DownloadResult> {
  url = await canonicalizeUrl(url);
  // The real output template is set per-production inside produceTo; this
  // placeholder is only here so buildDownloadArgs can return args/ext/type.
  const { args, ext, contentType } = buildDownloadArgs(
    url,
    formatId,
    kind,
    "media.%(ext)s",
  );

  const key = createHash("sha256")
    .update(`${url}|${formatId}|${kind}`)
    .digest("hex")
    .slice(0, 40);

  return getOrProduce(key, ext, contentType, (finalPath) =>
    produceTo(args, finalPath),
  );
}

/**
 * The yt-dlp build this worker is actually running.
 *
 * 🔴 Exposed because its absence cost a whole debugging session (2026-08-11).
 * Every YouTube download was failing — every quality, audio too, a 19-second
 * clip and a 60-minute one — while `/api/metadata` answered fine. From outside
 * the box that looks like a hundred different bugs; the actual cause is nearly
 * always the same one, and it is invisible: the binary is installed at IMAGE
 * BUILD time, so a worker running a few-week-old image is running a few-week-old
 * yt-dlp, and YouTube's player changes faster than that.
 *
 * Surfacing the version in /api/health turns "downloads are broken" into a
 * one-glance answer. Cached for a minute — this shells out, and /api/health is
 * polled by the container's own HEALTHCHECK every 30s.
 */
let versionCache: { at: number; value: string | null } | null = null;
const VERSION_TTL_MS = 60_000;

export async function ytdlpVersion(): Promise<string | null> {
  if (versionCache && Date.now() - versionCache.at < VERSION_TTL_MS) return versionCache.value;
  const value = await new Promise<string | null>((resolve) => {
    try {
      const child = spawn(YTDLP_BIN, ["--version"], { stdio: ["ignore", "pipe", "ignore"] });
      let out = "";
      const timer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          /* already gone */
        }
        resolve(null);
      }, 5_000);
      child.stdout.on("data", (c: Buffer) => {
        out += c.toString();
      });
      child.on("error", () => {
        clearTimeout(timer);
        resolve(null);
      });
      child.on("close", () => {
        clearTimeout(timer);
        const v = out.trim();
        resolve(v.length > 0 ? v : null);
      });
    } catch {
      resolve(null);
    }
  });
  versionCache = { at: Date.now(), value };
  return value;
}
