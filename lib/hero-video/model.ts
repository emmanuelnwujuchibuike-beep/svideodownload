/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE HERO VIDEOS — one config for the landing, /downloads and the Frenz AI hero
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-12-04: "two externally hosted cinematic videos that automatically alternate in a continuous slideshow …
 * a centralized configuration where I can easily replace the two video URLs and their poster images without modifying
 * the shared hero component … I want admin to be able to upload videos as well … some videos can be up to 30 seconds
 * but only 2 video slides for the hero".
 *
 * Where the two videos come from, in order:
 *   1. Admin → Landing → Hero videos (the `settings` row `hero_videos`) — an upload to R2 or a pasted direct link;
 *   2. HERO_VIDEO_DEFAULTS below — the code's own two slots. Fill these to ship videos without the admin.
 * Nothing shows until a slide has BOTH a video and a poster AND the switch is on: an empty slot renders the page exactly
 * as it was (the wave/robot hero).
 *
 * Browser-safe: no server imports. The server read is lib/hero-video/server.ts, the player
 * features/hero-video/hero-video-show.tsx.
 */

export const HERO_VIDEO_KEY = "hero_videos";

/** Exactly two slides take turns (owner: "only 2 video slide for the hero"). One working slide simply loops. */
export const HERO_VIDEO_SLIDES = 2;
/** The longest a slide may run (owner: "some videos can be up to 30 seconds"); half a second of encoder slack. */
export const HERO_VIDEO_MAX_SECONDS = 30;
export const HERO_VIDEO_MAX_SECONDS_SLACK = 0.5;
/** An upload's ceiling. 30 s of 1080p H.264 at a web bitrate is 10–25 MB; this leaves room without inviting a master file. */
export const HERO_VIDEO_MAX_BYTES = 80 * 1024 * 1024;
/** Poster ceiling. The editor makes a ~1280 px WebP/JPEG frame (~60–200 kB); a poster is the first thing a visitor loads. */
export const HERO_POSTER_MAX_BYTES = 600 * 1024;
/** Formats every browser we serve can play in a <video>. MOV/HEVC plays only in Safari, so it is refused with a reason. */
export const HERO_VIDEO_TYPES = ["video/mp4", "video/webm"] as const;
export const HERO_POSTER_TYPES = ["image/webp", "image/jpeg", "image/png", "image/avif"] as const;
/** Every upload lives under this R2 prefix, so a save only ever deletes objects this feature put there. */
export const HERO_VIDEO_PREFIX = "hero-videos/";
/**
 * An ORIGINAL the worker converts (owner, 2026-12-04, from an iPhone: Photos hands Safari a MOV, usually HEVC, which
 * Chrome and most Android phones cannot play). Its own prefix; deleted once converted. A 30 s 4K HEVC clip is ~150–200 MB.
 */
export const HERO_SOURCE_PREFIX = "hero-videos/src/";
export const HERO_SOURCE_MAX_BYTES = 400 * 1024 * 1024;
/** Supabase's post-media bucket (the fallback store) takes at most 100 MB a file (0014). */
export const HERO_SOURCE_SUPABASE_MAX_BYTES = 100 * 1024 * 1024;
export const HERO_SOURCE_TYPES = ["video/quicktime", "video/mp4", "video/x-m4v", "video/webm"] as const;
/** settings key prefix for one conversion's state (no new table) — `hero_video_job:<uuid>`. */
export const HERO_JOB_KEY_PREFIX = "hero_video_job:";

export interface HeroConvertJob {
  state: "queued" | "converting" | "done" | "failed";
  /** the original (one of our uploads under HERO_SOURCE_PREFIX) */
  source: string;
  /** where the result goes, the same store the original went to */
  backend: "r2" | "supabase";
  error?: string;
  result?: HeroVideoSlide;
  at: string;
}

/** The frame's shape is the first slide's own, held within these so the page never gets a sliver or a tower. */
export const HERO_RATIO_MIN = 4 / 5;
export const HERO_RATIO_MAX = 2.5;

export interface HeroVideoSlide {
  /** A DIRECT video file (MP4 H.264 or WebM) — never a YouTube/TikTok page or an embed player. */
  video: string;
  /** A light still shown until the video plays (and for Reduce Motion / Data Saver). */
  poster: string;
  /** The video's own pixels and length, measured when it was added (0 = unknown). */
  width: number;
  height: number;
  duration: number;
  /**
   * NOT stored — added when a page is generated (lib/hero-video/server.ts withPlaceholder): a ~1 kB blurred copy of the
   * poster as a data URL, written into the HTML so the hero shows a picture the instant the page arrives, before the
   * poster's own file (owner, 2026-12-04: "the purple background still shows after landing before the video").
   */
  blur?: string;
}

export interface HeroVideoSettings {
  /** The admin switch. Off = the pages keep their wave/robot hero. */
  enabled: boolean;
  slides: HeroVideoSlide[];
}

const EMPTY_SLIDE: HeroVideoSlide = { video: "", poster: "", width: 0, height: 0, duration: 0 };

/**
 * 🔵 THE CENTRAL CONFIG. Replace the two slots to change the videos in code (the admin's saved row wins when there is
 * one). Use direct, https video files — e.g.
 *   { video: "https://media.example.com/hero-1.mp4", poster: "https://media.example.com/hero-1.webp", width: 1920, height: 1080, duration: 24 }
 * and set `enabled: true`.
 */
export const HERO_VIDEO_DEFAULTS: HeroVideoSettings = {
  enabled: false,
  slides: [
    { ...EMPTY_SLIDE }, // Video 1 / Poster 1
    { ...EMPTY_SLIDE }, // Video 2 / Poster 2
  ],
};

const URL_MAX = 2048;

/** An absolute https URL, or "" — nothing else is ever stored or rendered. */
export function cleanMediaUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const value = raw.trim();
  if (!value || value.length > URL_MAX) return "";
  try {
    const u = new URL(value);
    return u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

const num = (v: unknown, max: number) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
};

export function normalizeSlide(raw: unknown): HeroVideoSlide {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    video: cleanMediaUrl(r.video),
    poster: cleanMediaUrl(r.poster),
    width: Math.round(num(r.width, 16384)),
    height: Math.round(num(r.height, 16384)),
    duration: Math.round(num(r.duration, 3600) * 100) / 100,
  };
}

/** Any stored value → exactly HERO_VIDEO_SLIDES slots (missing ones empty), never more. */
export function normalizeHeroVideos(raw: unknown): HeroVideoSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = Array.isArray(r.slides) ? r.slides : [];
  const slides = Array.from({ length: HERO_VIDEO_SLIDES }, (_, i) => normalizeSlide(list[i]));
  return { enabled: r.enabled === true, slides };
}

/** A slide that can be shown: a video, a poster, and not over the length limit when its length is known. */
export function isPlayableSlide(s: HeroVideoSlide): boolean {
  return !!s.video && !!s.poster && (s.duration === 0 || s.duration <= HERO_VIDEO_MAX_SECONDS + HERO_VIDEO_MAX_SECONDS_SLACK);
}

/** What the pages render: the playable slides, in order — or none (switch off, or nothing filled). */
export function publicHeroVideos(settings: HeroVideoSettings): HeroVideoSlide[] {
  if (!settings.enabled) return [];
  return settings.slides.filter(isPlayableSlide).slice(0, HERO_VIDEO_SLIDES);
}

/** The frame's aspect ratio: the first slide's own (clamped), 16:9 when its size is unknown. */
export function heroVideoRatio(slides: HeroVideoSlide[]): number {
  const s = slides[0];
  const r = s && s.width > 0 && s.height > 0 ? s.width / s.height : 16 / 9;
  return Math.min(HERO_RATIO_MAX, Math.max(HERO_RATIO_MIN, Math.round(r * 1000) / 1000));
}

/*
  Pages and players that are NOT a video file. A hero <video> cannot play them; they need the site's own embed player,
  which would put a third-party iframe and its megabytes of script on the landing's first screen. Refused with a reason
  rather than stored and silently broken.
*/
const PAGE_HOSTS = [
  /(^|\.)youtube\.com$/i,
  /(^|\.)youtu\.be$/i,
  /(^|\.)vimeo\.com$/i,
  /(^|\.)tiktok\.com$/i,
  /(^|\.)instagram\.com$/i,
  /(^|\.)facebook\.com$/i,
  /(^|\.)fb\.watch$/i,
  /(^|\.)x\.com$/i,
  /(^|\.)twitter\.com$/i,
  /(^|\.)dailymotion\.com$/i,
  /(^|\.)drive\.google\.com$/i,
  /(^|\.)streamable\.com$/i,
];

/** Why a link is not a direct media file a <video> can play, or null when it may be one (the server still probes it). */
export function embedOnlyProblem(url: string): string | null {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return "That isn't a valid link.";
  }
  if (PAGE_HOSTS.some((re) => re.test(host))) {
    return `${host} is a web page with its own player, not a video file. Download the video and upload it here, or use a direct .mp4 / .webm link.`;
  }
  if (/(^|\.)dropbox\.com$/i.test(host) && !/[?&](raw|dl)=1/.test(url)) {
    return "A Dropbox share page is not a video file — change the end of the link to ?raw=1, or upload the video here.";
  }
  return null;
}

/** What is wrong with a picked video file before any upload starts, or null. */
export function videoFileProblem(file: { type: string; size: number; name: string }): string | null {
  // MOV (an iPhone's) is NOT refused — the worker converts it (lib/hero-video/transcode-plan.ts)
  if (!sourceType(file)) return "Pick a video (MP4, MOV or WebM).";
  if (file.size > HERO_SOURCE_MAX_BYTES) return `That video is over ${Math.round(HERO_SOURCE_MAX_BYTES / (1024 * 1024))} MB. Trim it to 30 seconds or export it at 1080p.`;
  return null;
}

/** A picked file's type as the upload declares it ("" = not a video we take). An iPhone's MOV and an M4V count. */
export function sourceType(file: { type: string; name: string }): string {
  const type = file.type.toLowerCase();
  if ((HERO_SOURCE_TYPES as readonly string[]).includes(type)) return type;
  if (/\.mov$/i.test(file.name)) return "video/quicktime";
  if (/\.(mp4|m4v)$/i.test(file.name)) return "video/mp4";
  if (/\.webm$/i.test(file.name)) return "video/webm";
  return "";
}

/** What is wrong with a measured video, or null. */
export function measuredVideoProblem(m: { width: number; height: number; duration: number }): string | null {
  if (!(m.width > 0 && m.height > 0)) return "This browser can't show that video's picture — it is probably HEVC/H.265. Export it as MP4 (H.264).";
  if (!(m.duration > 0) || !Number.isFinite(m.duration)) return "Couldn't read the video's length.";
  if (m.duration > HERO_VIDEO_MAX_SECONDS + HERO_VIDEO_MAX_SECONDS_SLACK) return `That video is ${Math.round(m.duration)} s long — a hero video can be up to ${HERO_VIDEO_MAX_SECONDS} s.`;
  return null;
}

/** Both slides with their media, for the "Save" check. */
export function settingsProblem(s: HeroVideoSettings): string | null {
  for (const [i, slide] of s.slides.entries()) {
    const n = i + 1;
    if (!slide.video && !slide.poster) continue;
    if (!slide.video) return `Video ${n} has a poster but no video.`;
    if (!slide.poster) return `Video ${n} needs a poster image.`;
    if (slide.duration > HERO_VIDEO_MAX_SECONDS + HERO_VIDEO_MAX_SECONDS_SLACK) return `Video ${n} is longer than ${HERO_VIDEO_MAX_SECONDS} s.`;
  }
  if (s.enabled && publicHeroVideos(s).length === 0) return "Add at least one video before switching the hero videos on.";
  return null;
}
