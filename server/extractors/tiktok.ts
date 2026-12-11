import { detectPlatform } from "@/lib/platforms";
import { isProxyEligible, runWithForcedProxy } from "@/server/proxy/proxy-manager";
import type { MediaFormat, PlatformId, VideoMetadata } from "@/types";

import { extractorFetch } from "./http";
import { ExtractionError, type Extractor } from "./types";

/**
 * Fast, no-subprocess TikTok extractor — the "snaptik" approach.
 *
 * Instead of spawning yt-dlp (Python start-up + JS-challenge solving, ~5s), we
 * fetch the watch page with a desktop User-Agent and read the embedded
 * `__UNIVERSAL_DATA_FOR_REHYDRATION__` JSON state. From it we pull every
 * available bitrate (so we can offer up to the highest quality) plus a clean,
 * watermark-free playback URL. On ANY failure we throw, and the registry falls
 * back to yt-dlp so reliability is never worse than before.
 */

const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/*
  🔴 PHOTO POSTS LEFT THE DESKTOP PAGE (owner, 2026-10-25: "this TikTok link is failing to fetch … I have come across
  so many like that recently"). Measured that day on a /photo/ post (8 slides): TikTok's DESKTOP page for a photo post
  now renders without the post's data (no `webapp.video-detail` in the rehydration state), so native failed with
  "item missing" on every photo post; TikWM — the only other route — is rate-limited from the worker's shared IP, and
  yt-dlp can't read photo posts: the member waited ~18 s for a 422. The MOBILE page still carries the post, in a
  separate `api-data` script (`videoDetail.itemInfo.itemStruct`, the same item shape). So: parse both places, and
  when the desktop page has no item, ask once more as mobile Safari (nativeExtract).
*/
const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

const FETCH_HEADERS = {
  "User-Agent": DESKTOP_UA,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: "https://www.tiktok.com/",
};

const TIKTOK_TIMEOUT_MS = Number(process.env.TIKTOK_EXTRACTOR_TIMEOUT_MS || 8000);

interface TikTokBitrate {
  Bitrate?: number;
  QualityType?: number;
  GearName?: string;
  CodecType?: string;
  PlayAddr?: { Width?: number; Height?: number; UrlList?: string[] };
}

/**
 * TikTok's real codec per bitrate tier. Its high-quality gears are usually
 * bytevc1 (TikTok's H.265 flavor) — files that iOS saves as a generic "file"
 * and other players render as audio with no picture. Knowing the truth here
 * lets us (a) prefer an H.264 variant at the same height and (b) tell the
 * download service which streams need a transcode vs. play everywhere as-is.
 */
function codecOf(br: TikTokBitrate): "h264" | "hevc" | "av1" {
  const s = `${br.CodecType ?? ""} ${br.GearName ?? ""}`.toLowerCase();
  if (/bytevc2|av01|av1/.test(s)) return "av1";
  if (/bytevc1|h265|hevc|hvc1/.test(s)) return "hevc";
  return "h264";
}

interface TikTokItem {
  id?: string;
  desc?: string;
  createTime?: number | string;
  author?: { uniqueId?: string; nickname?: string; avatarThumb?: string; avatarMedium?: string };
  music?: { title?: string; playUrl?: string };
  stats?: { playCount?: number; diggCount?: number };
  video?: {
    duration?: number;
    cover?: string;
    originCover?: string;
    dynamicCover?: string;
    playAddr?: string;
    downloadAddr?: string;
    width?: number;
    height?: number;
    bitrateInfo?: TikTokBitrate[];
  };
  // Photo / slideshow posts.
  imagePost?: {
    images?: { imageURL?: { urlList?: string[] } }[];
  };
}

// Short-link resolution is a single redirect hop, not a full page fetch — this
// used to have NO timeout at all (the only leg in this file without one,
// confirmed 2026-08-16), so a slow/wedged vm./vt.tiktok.com left the whole
// extraction stalled before TikWM or the native path even got a turn.
const TIKTOK_RESOLVE_TIMEOUT_MS = Number(process.env.TIKTOK_RESOLVE_TIMEOUT_MS || 6000);

async function resolveUrl(url: string): Promise<string> {
  // Short links (vm./vt.tiktok.com) redirect to the canonical watch URL.
  if (/\b(vm|vt)\.tiktok\.com\b/i.test(url)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIKTOK_RESOLVE_TIMEOUT_MS);
    try {
      const res = await extractorFetch(
        url,
        {
          method: "HEAD",
          redirect: "follow",
          headers: { "User-Agent": DESKTOP_UA },
          signal: controller.signal,
        },
        "tiktok",
      );
      return res.url || url;
    } catch {
      // A stalled/failed redirect resolves to the short link itself — TikWM
      // accepts short links directly, so this degrades to "skip the shortcut,
      // let the next leg handle it" rather than stalling the whole chain.
      return url;
    } finally {
      clearTimeout(timer);
    }
  }
  return url;
}

function extractStateJson(html: string): unknown {
  const marker =
    '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">';
  const start = html.indexOf(marker);
  if (start === -1) {
    // Name what came back instead — a login wall, a verify page and an empty
    // shell need different fixes, and "not found" hid which one it was.
    const title = (html.match(/<title>([^<]{0,80})/i)?.[1] ?? "").trim();
    throw new ExtractionError(`TikTok state not found [html:${html.length}b title:"${title}"]`);
  }
  const from = start + marker.length;
  const end = html.indexOf("</script>", from);
  if (end === -1) throw new ExtractionError("TikTok state not terminated");
  try {
    return JSON.parse(html.slice(from, end));
  } catch {
    throw new ExtractionError("TikTok state not parseable");
  }
}

/** A `<script id="…">` block's JSON, or null (absent / not JSON). */
function scriptJsonById(html: string, id: string): unknown {
  const open = html.indexOf(`<script id="${id}"`);
  if (open === -1) return null;
  const start = html.indexOf(">", open) + 1;
  const end = html.indexOf("</script>", start);
  if (start <= 0 || end === -1) return null;
  try {
    return JSON.parse(html.slice(start, end));
  } catch {
    return null;
  }
}

/**
 * The post on a TikTok page, wherever this page keeps it: the rehydration state's `webapp.video-detail` (desktop
 * video pages), or the `api-data` script's `videoDetail` (the mobile page — the only place a photo post's slides are
 * served since 2026-10-25). Throws the first reason when neither has it. Exported for the test.
 */
export function findItemInPage(html: string): TikTokItem {
  let first: unknown;
  try {
    return findItemStruct(extractStateJson(html));
  } catch (e) {
    first = e;
  }
  const api = scriptJsonById(html, "api-data") as { videoDetail?: { itemInfo?: { itemStruct?: TikTokItem } } } | null;
  const item = api?.videoDetail?.itemInfo?.itemStruct;
  if (item?.video || item?.imagePost?.images?.length) return item;
  throw first;
}

function findItemStruct(state: unknown): TikTokItem {
  const scope = (state as Record<string, unknown>)?.["__DEFAULT_SCOPE__"] as
    | Record<string, unknown>
    | undefined;
  const detail = scope?.["webapp.video-detail"] as
    | { itemInfo?: { itemStruct?: TikTokItem } }
    | undefined;
  const item = detail?.itemInfo?.itemStruct;
  // Accept video posts AND photo/slideshow (imagePost) posts.
  if (!item?.video && !item?.imagePost?.images?.length) {
    throw new ExtractionError("TikTok item missing");
  }
  return item;
}

/**
 * The headers a NATIVE format is fetched with.
 *
 * 🔴 THE PAGE'S COOKIES ARE THE KEY TO THE CDN (outage 2026-10-08, and the open
 * item of 2026-09-28). TikTok's media hosts (`v16-webapp-prime…`) answer Akamai
 * 403 unless the request carries the cookies the video PAGE just set —
 * `tt_chain_token` above all. yt-dlp works for exactly this reason: its cookie
 * jar replays them. We dropped them, so a native extraction "succeeded" and every
 * video download from it failed; only audio (a different host) still worked.
 * Carried here, native's formats are downloadable on their own, and TikTok video
 * no longer depends on TikWM answering (its free tier is one request per second
 * per IP — one shared worker IP loses that race under ordinary traffic).
 *
 * The worker fetches the page and the media from the same egress, and the
 * download reads the metadata it cached at preview time, so these are the
 * cookies of the session that produced the URLs.
 */
export function nativeHeaders(pageCookie: string | null): Record<string, string> {
  return {
    "User-Agent": DESKTOP_UA,
    Referer: "https://www.tiktok.com/",
    ...(pageCookie ? { Cookie: pageCookie } : {}),
  };
}

/** `Set-Cookie` lines → one `Cookie` header value (name=value pairs only). */
export function cookieFromSetCookie(lines: readonly string[]): string | null {
  const pairs = lines
    .map((l) => l.split(";")[0]?.trim() ?? "")
    .filter((kv) => /^[^=s;]+=[^;]*$/.test(kv));
  return pairs.length ? pairs.join("; ") : null;
}

/** Image (photo / slideshow) post → one downloadable image per slide. */
function buildImageFormats(item: TikTokItem, pageCookie: string | null = null): MediaFormat[] {
  const headers = nativeHeaders(pageCookie);
  const images = item.imagePost?.images ?? [];
  const formats: MediaFormat[] = [];
  images.forEach((img, i) => {
    const url = img.imageURL?.urlList?.find((u) => u.startsWith("http"));
    if (!url) return;
    formats.push({
      formatId: `img-${i}`,
      kind: "image",
      label: `Photo ${i + 1}`,
      ext: "jpg",
      resolution: null,
      fps: null,
      filesize: null,
      tbr: null,
      vcodec: null,
      acodec: null,
      directUrl: url,
      httpHeaders: headers,
      /*
        🔴 The flag that makes multi-select work (owner, 2026-08-10: "select all
        button in multiple download still doesn't work").

        `PreviewCard` decides a post is batchable from `formats.filter(f =>
        f.isSeparateItem).length > 1`. TikTok never set it — Snapchat did — so
        an eleven-photo slideshow produced eleven formats that the panel could
        not see as separate items. It fell back to `tab === "image" ? imageFormats
        : []`, which means the batch panel and its Select all appeared only when
        the image tab happened to be active, and did nothing otherwise.

        These ARE distinct media from one post, which is exactly what the flag
        means. Set only when there is more than one, so a single-photo post is
        still an ordinary download rather than a batch of one.
      */
      isSeparateItem: images.length > 1,
    });
  });
  // Slideshows usually carry a sound too.
  if (item.music?.playUrl) {
    formats.push({
      formatId: "audio",
      kind: "audio",
      label: "Audio (M4A)",
      ext: "m4a",
      resolution: null,
      fps: null,
      filesize: null,
      tbr: null,
      vcodec: null,
      acodec: "aac",
      directUrl: item.music.playUrl,
      httpHeaders: headers,
    });
  }
  if (formats.length === 0) {
    throw new ExtractionError("No TikTok images found");
  }
  return formats;
}

export function buildFormats(item: TikTokItem, pageCookie: string | null = null): MediaFormat[] {
  const video = item.video!;
  const headers = nativeHeaders(pageCookie);

  const formats: MediaFormat[] = [];

  // WATERMARK-FREE GUARANTEE: we only ever read `bitrateInfo.PlayAddr` and
  // `video.playAddr` — TikTok's clean playback sources. We deliberately never
  // touch `video.downloadAddr`, which is the watermarked "Save video" asset.
  const bitrates = (video.bitrateInfo || [])
    .slice()
    .sort((a, b) => (b.Bitrate ?? 0) - (a.Bitrate ?? 0));

  // ONE entry per height. TikTok exposes most heights in several codecs; an
  // H.264 variant wins over a higher-bitrate bytevc1/AV1 one because it plays
  // everywhere without a server transcode (the transcode is the fragile step
  // that used to turn "high quality" into an audio-only or unplayable file).
  const byHeight = new Map<number, { url: string; codec: string; tbr: number | null }>();
  for (const br of bitrates) {
    const url = br.PlayAddr?.UrlList?.find((u) => u.startsWith("http"));
    if (!url) continue;
    const height = br.PlayAddr?.Height || video.height || 0;
    const codec = codecOf(br);
    const cur = byHeight.get(height);
    if (!cur || (codec === "h264" && cur.codec !== "h264")) {
      byHeight.set(height, { url, codec, tbr: br.Bitrate ? Math.round(br.Bitrate / 1000) : null });
    }
  }

  /*
    ── H.264 FIRST, then by height (owner, carried over from 2026-08-09) ───────

    "TikTok native fallback still needs a transcode (23s TTFB when TikWM refuses
    a video)."

    This is the same defect that was fixed on the TikWM path in `3135d28`
    ("default to the stream that doesn't need re-encoding") — but only that path
    was fixed. Here the list was still ordered by HEIGHT alone, and the loop
    above only prefers H.264 *within* one height. So whenever TikTok offered
    1080p as bytevc1 and 720p as H.264 — its normal shape, since the top gears
    are the ones it encodes in bytevc1 — the tallest tier led the list, became
    the default pick, and every download of that video paid for a full server
    re-encode. That is the 23 seconds.

    Ordering by "plays everywhere" first and resolution second makes the default
    a stream that can be handed straight to the browser. The taller bytevc1 tier
    is still OFFERED, immediately below and truthfully labelled, so nobody loses
    the option — they just stop getting it without asking.

    Height still breaks ties inside each group, so this is "the best H.264", not
    "any H.264".
  */
  /*
    🔴 2026-10-24 — BEST QUALITY FIRST (owner: "the Tiktok multiple Download always Download in low quality and single
    post too … I have complained about this too many times"). Measured on production the same day: the native route now
    answers, and for most videos TikTok's tall tier (720 × 1280) exists ONLY as HEVC while the H.264 copy is 576 × 1024 —
    so the H.264-first order above handed every default download the smaller file. The same call was made for TikWM on
    2026-10-16. An HEVC-capable device (iPhone) gets the HEVC tier byte for byte; other devices get it converted to
    H.264; a failed conversion rescues with the H.264 sibling (download-service). AV1 stays below another codec at the
    same height — the one codec a conversion is slow and fragile for.
  */
  const ordered = [...byHeight.entries()].sort((a, b) => {
    if (a[0] !== b[0]) return b[0] - a[0];
    const aAv1 = a[1].codec === "av1" ? 1 : 0;
    const bAv1 = b[1].codec === "av1" ? 1 : 0;
    return aAv1 - bAv1;
  });

  for (const [height, tier] of ordered) {
    // HEVC is delivered as-is to every device now (owner, 2026-10-30 — download-service HEVC_TO_EVERY_DEVICE): only AV1 converts
    const fast = tier.codec !== "av1";
    const best = formats.length === 0;
    formats.push({
      formatId: `tt-${formats.length}`,
      kind: "video",
      /*
        Say what the slow one costs.

        A row labelled plainly "1080p" next to one labelled "720p" reads as
        strictly better, which is how the expensive path kept getting chosen.
        It is better *pixels* and worse *everything else*, and the label is the
        only place that can be said.
      */
      label: best
        ? height
          ? `${height}p · Best quality`
          : "HD · Best quality"
        : fast
          ? height
            ? `${height}p`
            : "HD"
          : height
            ? `${height}p · converts on download`
            : "Best quality · converts on download",
      ext: "mp4",
      resolution: height ? `${height}p` : null,
      fps: null,
      filesize: null,
      tbr: tier.tbr,
      vcodec: tier.codec,
      acodec: "aac",
      directUrl: tier.url,
      httpHeaders: headers,
    });
  }

  // Fallback to the top-level playAddr if no bitrate list was present.
  if (formats.length === 0 && video.playAddr) {
    formats.push({
      formatId: "tt-0",
      kind: "video",
      label: video.height ? `${video.height}p` : "HD",
      ext: "mp4",
      resolution: video.height ? `${video.height}p` : null,
      fps: null,
      filesize: null,
      tbr: null,
      vcodec: "h264",
      acodec: "aac",
      directUrl: video.playAddr,
      httpHeaders: headers,
    });
  }

  if (formats.length === 0) {
    throw new ExtractionError("No TikTok playback URL found");
  }

  // Audio (original sound) when available — direct proxy, no transcode.
  if (item.music?.playUrl) {
    formats.push({
      formatId: "audio",
      kind: "audio",
      label: "Audio (M4A)",
      ext: "m4a",
      resolution: null,
      fps: null,
      filesize: null,
      tbr: null,
      vcodec: null,
      acodec: "aac",
      directUrl: item.music.playUrl,
      httpHeaders: headers,
    });
  }

  return formats;
}

/**
 * Fallback via the free TikWM API. TikTok serves datacenter IPs a blank page,
 * so when the native page parse fails (and for region-locked videos) this
 * returns the no-watermark video, the sound, OR each image of a photo post.
 */
interface TikWmData {
  id?: string;
  title?: string;
  cover?: string;
  duration?: number;
  play?: string;
  hdplay?: string;
  size?: number;
  hd_size?: number;
  music?: string;
  images?: string[];
  /**
   * 🔴 TIKTOK LIVE PHOTOS — parallel to `images`, and the reason a video was
   * being handed out as a JPG.
   *
   * A photo post's slides are not all stills. A slide can be a Live Photo (a
   * short MP4 with sound), and TikWM reports that in a SECOND array aligned by
   * index with `images`:
   *
   *     images:      [ "…photomode…jpeg", "…photomode…jpeg" ]
   *     live_images: [ null,              "…video_mp4…"     ]
   *
   * `null` means that slide really is a still. A URL means it is a video.
   * Measured on the owner's own link, 2026-09-09.
   */
  live_images?: (string | null)[];
  author?: { nickname?: string; unique_id?: string; avatar?: string };
}
function abs(u: string): string {
  return u.startsWith("http") ? u : `https://www.tikwm.com${u}`;
}
/**
 * How long the fast path gets before we stop calling it the fast path.
 *
 * 🔴 It previously had NO timeout at all (owner, 2026-08-09: "TikTok fetching
 * now takes time to fetch" — measured 15.4s and 18.0s on cold links, against
 * 0.96s cached).
 *
 * TikWM is tried FIRST precisely because it is normally sub-second. With no
 * deadline, a slow or wedged TikWM meant the whole chain waited on it before
 * even starting the native parse (8s) and yt-dlp behind that — so the one route
 * chosen for being quick was setting the floor for how slow everything else
 * could be.
 *
 * ── Why 12s and not the 5s this shipped with ─────────────────────────────────
 * 5s was wrong, and measuring it live is the only reason that is known. TikWM
 * was answering in slightly over five seconds, so the cap made it lose every
 * race — and what it lost to is far worse than waiting: the native parse
 * returns bitrate tiers whose codec we cannot trust, every one of which has to
 * be re-encoded. Measured on the owner's link, capping at 5s took the download
 * from 4 seconds to 76.
 *
 * A ceiling was still the right idea; the number was simply set against how
 * long TikWM SHOULD take instead of against what happens when it is skipped.
 * The fallback here is expensive, so the deadline is generous: 12s bounds the
 * pathological case (it used to be unbounded) while still letting the route
 * that produces a directly-streamable H.264 file win whenever it can answer.
 */
const TIKWM_TIMEOUT_MS = Number(process.env.TIKWM_TIMEOUT_MS || 12000);
/**
 * The grace window in `preferTikTokRoute`: how long the PREFERRED route gets
 * once the other one has answered — native, for a video (its CDN delivers the
 * file far faster than TikWM's host); TikWM, for a photo post (Live Photos).
 * A little preview latency, spent only when the preferred route is behind.
 */
const NATIVE_GRACE_MS = Number(process.env.TIKTOK_NATIVE_GRACE_MS || 1500);

/**
 * TikWM data → our format list. Pure, so the slide mapping is testable.
 *
 * 🔴 Extracted 2026-09-09 because it was NOT testable and it was WRONG: every
 * slide of a photo post was stamped , so a TikTok Live Photo —
 * a real MP4 — was handed out as a JPG. The bug lived inside an async function
 * that also did the fetch, so no test could reach it without a network.
 */
export function buildTikWmFormats(d: TikWmData): MediaFormat[] {
  const headers = { "User-Agent": DESKTOP_UA, Referer: "https://www.tiktok.com/" };
  const formats: MediaFormat[] = [];

  if (Array.isArray(d.images) && d.images.length) {
    /*
      ── 🔴 A SLIDE IS NOT ALWAYS A PHOTO (owner, 2026-09-09) ───────────────

      "this tiktok link is a multiple post of one image and one video but when
      fetched it shows both as image instead of one as video."

      Exactly right, and this was the line. Every slide was stamped
      `kind: "image"` because only `d.images` was read — but TikWM reports
      Live Photos in a SECOND array aligned by index, and for the owner's post
      it held `[null, "…mime_type=video_mp4…"]`. Slide two is a real MP4 and
      was being handed out as a JPG.

      ⚠️ The obvious fix — "if there are images AND a `play`, emit both" —
      would have been WRONG, and checking is what caught it. On a photo post
      `d.play` is the MUSIC track: measured on this link,
      `d.play === d.music_info.play`, `duration: 0`, `hdplay: null`, and the
      host is `v16-ies-music`. Emitting it as a video would have offered the
      soundtrack as the missing clip.

      So the per-slide array is the only honest source, and each slide becomes
      ONE item of whichever kind it actually is — which keeps the batch count
      equal to the number of slides in the post.
    */
    const live = Array.isArray(d.live_images) ? d.live_images : [];
    const multi = d.images.length > 1;

    d.images.forEach((img, i) => {
      const motion = typeof live[i] === "string" && /^https?:\/\//i.test(live[i]!) ? live[i]! : null;

      if (motion) {
        formats.push({
          formatId: `live-${i}`,
          kind: "video",
          // Named for what it is on TikTok, so somebody recognises the slide
          // they are looking at rather than wondering where a photo went.
          label: `Photo ${i + 1} · Live`,
          ext: "mp4",
          resolution: null,
          fps: null,
          filesize: null,
          tbr: null,
          // TikTok's Live Photo renditions are H.264/AAC; naming them lets
          // the download path stream-copy instead of probing and re-encoding.
          vcodec: "h264",
          acodec: "aac",
          directUrl: abs(motion),
          httpHeaders: headers,
          isSeparateItem: multi,
        });
        return;
      }

      formats.push({
        formatId: `img-${i}`,
        kind: "image",
        label: `Photo ${i + 1}`,
        ext: /\.png/i.test(img) ? "png" : "jpg",
        resolution: null,
        fps: null,
        filesize: null,
        tbr: null,
        vcodec: null,
        acodec: null,
        directUrl: abs(img),
        httpHeaders: headers,
        /* Same flag, same reason as `buildImageFormats` — this is the path
           that actually serves photo posts in production, since TikTok gives
           datacenter IPs a blank page. Missing it here is what the owner hit. */
        isSeparateItem: multi,
      });
    });
  } else {
    /*
      Keep BOTH streams — but the H.264 one goes FIRST (owner, 2026-08-09:
      "this TikTok link takes too much time while preparing").

      TikWM's `hdplay` is very often bytevc1/H.265. That plays nowhere
      reliably outside Safari, so the server has to re-encode it to H.264 —
      and a re-encode is not a copy, it is minutes of CPU. Measured on the
      owner's link: `hdplay` took 55 SECONDS to first byte, while `play`
      (already H.264, streamed as-is) took 4.

      `play` was second in this list, so it was never the default; everyone
      got the 55-second path without choosing it. Ordering H.264 first makes
      the fast, universally-playable stream what you get unless you ask for
      the other one — and the other one now says what it costs.
    */
    /*
      🔴 2026-10-16 (owner): "all Download now download in lower quality … it
      doesn't suppose to affect the quality". The 2026-08-09 order below (H.264
      `play` first) only cost quality while TikTok's own page route usually won
      with real per-height tiers. Since TikTok answers that route with a 1.5 KB
      challenge page (2026-10-16: production serves TikWM for every link tried,
      and a home connection gets the same challenge;
      yt-dlp 2026.08.19 lists the same ceiling: H.264 576x1024, HEVC 720x1280),
      every TikTok link is TikWM, and the default was its 576p H.264 copy.
      Now the HD tier is first: an HEVC-capable device (iPhone) gets it byte for
      byte with no conversion (download-service's clientPlaysHevc path), other
      devices get it converted to H.264, and a failed conversion falls back to
      the H.264 copy. When both are the same file, the probe finds H.264 and
      it is remuxed in about a second. The original reasoning is kept below.
    */
    if (d.hdplay)
      formats.push({
        formatId: "tt-0",
        kind: "video",
        label: "HD · Best quality",
        ext: "mp4",
        resolution: null,
        fps: null,
        /*
          🔴 Deliberately NULL, not `hd_size` (owner: "make the file size in
          the quality review accurate… not showing a small file size while
          the main size is higher").

          `hd_size` describes the H.265 SOURCE. What we deliver is that source
          re-encoded to H.264, which is a different file and a much bigger
          one — measured on the owner's link, 16.4 MB advertised against 43.4
          MB delivered, 2.6× out. There is no honest number to put here
          without encoding the file first, so the review shows none rather
          than one that is wrong.
        */
        filesize: null,
        tbr: null,
        vcodec: null,
        acodec: "aac",
        directUrl: abs(d.hdplay),
        httpHeaders: headers,
      });
    if (d.play && d.play !== d.hdplay)
      formats.push({
        formatId: d.hdplay ? "tt-sd" : "tt-0",
        kind: "video",
        label: d.hdplay ? "Fast · smaller file" : "HD · No watermark",
        ext: "mp4",
        resolution: null,
        fps: null,
        // Delivered byte-for-byte, so this number is exact.
        filesize: typeof d.size === "number" && d.size > 0 ? d.size : null,
        tbr: null,
        vcodec: "h264",
        acodec: "aac",
        directUrl: abs(d.play),
        httpHeaders: headers,
      });
  }
  if (d.music)
    formats.push({
      formatId: "audio",
      kind: "audio",
      label: "Audio (MP3)",
      ext: "mp3",
      resolution: null,
      fps: null,
      filesize: null,
      tbr: null,
      vcodec: null,
      acodec: "aac",
      directUrl: abs(d.music),
      httpHeaders: headers,
    });
  return formats;
}

/**
 * TikWM's free tier allows ONE request per second, and says so in words rather
 * than with a 429: `{"code":-1,"msg":"Free Api Limit: 1 request/second."}` with
 * HTTP 200. Measured live, 2026-09-28.
 *
 * 🔴 This is a rate limit, not a verdict about the video, and treating it as one
 * was half of an outage: a refused TikWM call answers null, native then wins the
 * race, and native's formats cannot be downloaded at all (see the race below).
 * One short retry converts the commonest transient refusal into an answer.
 */
const TIKWM_RATE_LIMIT_RE = /free api limit/i;
/** Just over the vendor's own window, so the retry lands after it has reset. */
const TIKWM_RATE_LIMIT_RETRY_MS = 1200;

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  🔴 TIKWM IS PREFERRED — the race decides LATENCY, never the ROUTE
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Both routes run in parallel, so nothing gets slower. But they do not produce
 * equally usable results, and `Promise.any` treated them as if they did:
 *
 *   TikWM   `tt-sd` / `tt-0` pointing at TikWM's OWN re-encode. Downloads.
 *   native  `tt-0…tt-N` pointing at TikTok's CDN (`v16-webapp-prime…`), which
 *           answers Akamai **403 Access Denied** without the page's session
 *           cookie — and `buildFormats` does not carry it.
 *
 * So when native won, extraction "succeeded" and every video download then
 * failed: ffmpeg could not open the URL and `/api/download` answered 502, which
 * Cloudflare served as its own HTML "502: Bad gateway" page. Measured on
 * production, 2026-09-28, the same video twice:
 *
 *   canonical URL → native (`tt-1,tt-2,tt-0`) → download **502**
 *   short link    → TikWM  (`tt-sd,tt-0`)     → download **200, 6.8 MB**
 *
 * The 2026-09-13 notes predicted exactly this ("so 'let native win' would 403 at
 * download time today"). It became an outage once TikWM got slow enough — helped
 * by its one-request-per-second free limit — to start losing the race routinely.
 *
 * Native remains a genuine fallback for when TikWM cannot answer at all: its
 * title, thumbnail and duration are good, and the registry's yt-dlp fallback can
 * still fetch the media.
 *
 * ── Why the ROUTE is tagged rather than sniffed from the result ─────────────
 * `tt-0` is a format id BOTH routes emit (TikWM when there is no `hdplay`,
 * native when the first tier is the only one), so inspecting the returned
 * formats cannot tell them apart. The tag is which promise resolved.
 *
 * Exported for the test: the grace window is the whole behaviour, and a rule
 * that cannot be asserted on is a rule nobody can trust.
 */
/** A photo / slideshow result — only TikWM reads TikTok Live Photos (live_images, 2026-09-09). */
function isPhotoPost(m: VideoMetadata): boolean {
  return m.formats.some((f) => f.kind === "image") || m.formats.some((f) => f.formatId.startsWith("live-"));
}

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  🔴 NATIVE LEADS FOR VIDEO, TIKWM FOR PHOTOS (2026-10-08)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * The 2026-09-28 rule ("TikWM preferred") existed because native's formats
 * 403'd without the page's cookies. They carry those cookies now
 * (`nativeHeaders`), and measured on production the same day the two routes
 * differ where the member feels it — the FILE:
 *
 *   TikWM   6.8 MB from TikWM's own server: first byte 2.3 s, total 29 s
 *           (~250 KB/s). Its free tier is also 1 request/s per IP.
 *   native  2.3 MB from TikTok's CDN in ~2 s; real per-height tiers, H.264
 *           first (quality-ladder.ts).
 *
 * Owner, 2026-10-08: "the speed is what needs attention". So for a VIDEO:
 *   · native answers first → it wins at once (no waiting for TikWM);
 *   · TikWM answers first  → native gets a short grace (`graceMs`) — a little
 *     preview latency buys a much faster download — then TikWM is used.
 * For a PHOTO post TikWM is still preferred: only it reports Live Photo slides.
 *
 * The route is tagged by which promise resolved, never sniffed from the format
 * ids (`tt-0` is emitted by both). Exported for the test.
 */
export async function preferTikTokRoute(
  viaApi: Promise<VideoMetadata>,
  viaNative: Promise<VideoMetadata>,
  graceMs: number,
  /** For the log line only. */
  url = "",
): Promise<VideoMetadata> {
  const within = <T>(p: Promise<T>) => Promise.race([p.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), graceMs))]);
  const first = await Promise.any([viaApi.then((m) => ({ route: "tikwm" as const, m })), viaNative.then((m) => ({ route: "native" as const, m }))]);

  if (first.route === "native") {
    if (!isPhotoPost(first.m)) return first.m;
    return (await within(viaApi)) ?? first.m;
  }
  if (isPhotoPost(first.m)) return first.m;
  const native = await within(viaNative);
  if (native && !isPhotoPost(native)) return native;
  console.warn("[tiktok] native did not answer within the grace window — serving TikWM (slower file host)", { url: url.slice(0, 120) });
  return first.m;
}

/** TikWM's real top-file bitrate (hd_size over duration), kept beside its answer for the story comparison. */
const tikwmTopKbps = new WeakMap<VideoMetadata, number>();

async function tikwmExtract(
  url: string,
  platform: ReturnType<typeof detectPlatform>,
): Promise<VideoMetadata | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIKWM_TIMEOUT_MS);
  try {
    const call = async () => {
      const res = await extractorFetch(
        `https://www.tikwm.com/api/?hd=1&url=${encodeURIComponent(url)}`,
        {
          headers: { "User-Agent": DESKTOP_UA, Accept: "application/json" },
          signal: controller.signal,
        },
        "tiktok",
      );
      if (!res.ok) {
        console.warn("[tiktok] TikWM HTTP", res.status);
        return null;
      }
      return (await res.json()) as { code?: number; msg?: string; data?: TikWmData };
    };

    let j = await call();
    if (j && j.code !== 0 && TIKWM_RATE_LIMIT_RE.test(j.msg ?? "")) {
      // Wait out the vendor's one-per-second window once. The outer abort still
      // bounds the whole attempt, so this cannot extend past TIKWM_TIMEOUT_MS.
      await new Promise((r) => setTimeout(r, TIKWM_RATE_LIMIT_RETRY_MS));
      if (!controller.signal.aborted) j = await call();
    }

    if (!j || j.code !== 0 || !j.data) {
      console.warn("[tiktok] TikWM gave no answer", { code: j?.code ?? null, msg: (j?.msg ?? (j ? "" : "http error")).slice(0, 120) });
      return null;
    }
    const d = j.data;
    const formats = buildTikWmFormats(d);
    if (formats.length === 0) return null;

    const meta: VideoMetadata = {
      id: d.id || crypto.randomUUID(),
      platform: platform.id,
      platformName: platform.name,
      sourceUrl: url,
      title: d.title?.trim().slice(0, 200) || "TikTok",
      description: d.title?.trim() || null,
      thumbnail: d.cover ? abs(d.cover) : null,
      durationSeconds: d.duration ?? null,
      creator: d.author?.nickname || d.author?.unique_id || null,
      creatorHandle: d.author?.unique_id || null,
      creatorAvatar: d.author?.avatar ? abs(d.author.avatar) : null,
      uploadDate: null,
      viewCount: null,
      likeCount: null,
      webpageUrl: url,
      formats,
      extractor: "tiktok",
    };
    const topBytes = d.hd_size || d.size || 0;
    if (topBytes > 0 && d.duration && d.duration > 0) tikwmTopKbps.set(meta, Math.round((topBytes * 8) / d.duration / 1000));
    return meta;
  } catch {
    // Includes the abort above: a TikWM that missed its deadline is simply
    // "no answer", and the caller falls through to the native parse.
    return null;
  } finally {
    // Every return path passes through here — a leaked timer would hold the
    // serverless invocation open long after the response has been sent.
    clearTimeout(timer);
  }
}

/**
 * Which pages the native route asks for, in order (2026-10-27). Pure, so the order — the whole fix — is testable:
 * a /photo/ link → mobile, then mobile through the proxy; anything else → desktop, mobile, then mobile through the
 * proxy. The proxy step only exists when a proxy is configured for TikTok.
 */
/**
 * A TikTok STORY link (owner, 2026-10-31: "make the story download in high quality"): a /video/<id> watch URL that
 * the share sheet marks with aweme_type=40 / story_type. Measured that day on production: the desktop page gave a
 * story ONE stream (H.264 576x1024, ~306 kbps — the file is exactly that, byte for byte, before we touch it) and TikWM
 * the same file, where a post usually also has an HEVC 720x1280 tier.
 */
export function isTikTokStoryUrl(url: string): boolean {
  return /[?&](?:aweme_type=40|story_type=\d)/.test(url);
}

/** The same watch URL without the share sheet's query — the page TikTok renders for a plain visit. */
export function cleanWatchUrl(url: string): string | null {
  const m = /^(https:\/\/www\.tiktok\.com\/@[^/?#]+\/video\/\d+)/.exec(url);
  return m ? m[1]! : null;
}

/** One stream a page offers, for the log and the comparison. */
export interface GearSummary {
  height: number;
  width: number;
  kbps: number | null;
  codec: string;
}

export function gearsOf(item: TikTokItem): GearSummary[] {
  const v = item.video;
  if (!v) return [];
  const list = (v.bitrateInfo ?? []).filter((b) => b.PlayAddr?.UrlList?.some((u) => u.startsWith("http")));
  if (!list.length && v.playAddr) return [{ height: v.height ?? 0, width: v.width ?? 0, kbps: null, codec: "h264" }];
  return list
    .map((b) => ({ height: b.PlayAddr?.Height || v.height || 0, width: b.PlayAddr?.Width || v.width || 0, kbps: b.Bitrate ? Math.round(b.Bitrate / 1000) : null, codec: codecOf(b) }))
    .sort((a, b) => b.height - a.height || (b.kbps ?? 0) - (a.kbps ?? 0));
}

/** Better = taller, then a higher bitrate. Positive when `a` beats `b`. */
export function compareGears(a: GearSummary | undefined, b: GearSummary | undefined): number {
  if (!a) return b ? -1 : 0;
  if (!b) return 1;
  return a.height - b.height || (a.kbps ?? 0) - (b.kbps ?? 0);
}

export function tiktokPageAttempts(resolvedUrl: string, proxyAvailable: boolean): Array<{ headers: Record<string, string>; proxy: boolean }> {
  const desktop = { headers: FETCH_HEADERS, proxy: false };
  const mobile = { headers: { ...FETCH_HEADERS, "User-Agent": MOBILE_UA }, proxy: false };
  const viaProxy = { ...mobile, proxy: true };
  const list = /\/photo\/\d+/.test(resolvedUrl) ? [mobile] : [desktop, mobile];
  return proxyAvailable ? [...list, viaProxy] : list;
}

async function nativeExtract(
  url: string,
  platform: ReturnType<typeof detectPlatform>,
): Promise<VideoMetadata> {
  const resolved = await resolveUrl(url);

  const fetchPage = (headers: Record<string, string>) => fetchPageAt(resolved, headers);
  async function fetchPageAt(pageUrl: string, headers: Record<string, string>): Promise<{ html: string; pageCookie: string | null }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIKTOK_TIMEOUT_MS);
    try {
      const res = await extractorFetch(pageUrl, { headers, redirect: "follow", signal: controller.signal }, "tiktok");
      if (!res.ok) throw new ExtractionError(`TikTok responded ${res.status}`);
      return { html: await res.text(), pageCookie: cookieFromSetCookie(res.headers.getSetCookie?.() ?? []) };
    } catch (e) {
      // our own deadline, named — a bare "This operation was aborted" hid it
      if (controller.signal.aborted) throw new ExtractionError(`TikTok page timed out after ${TIKTOK_TIMEOUT_MS}ms`);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  /*
    Where the post is (owner, 2026-10-27: "these tiktok multiple Download is failing again … and taking too much
    time", vt.tiktok.com/ZSgVnvTD2 → a /photo/ post; production 422 after 23 s):
      · a PHOTO post is only ever on the MOBILE page (api-data) since 2026-10-25 — so a /photo/ link asks the mobile
        page FIRST and never waits on the desktop one (it used to fetch ~400 kB of desktop page for nothing);
      · a VIDEO tries desktop, then mobile, as before;
      · a page that comes back 200 WITHOUT the post (what a datacenter IP gets: measured locally the same mobile page
        has the post) is not a "block" to extractorFetch, so the residential proxy never got a turn. Now the mobile
        page is asked once more through the proxy — only when a proxy is configured for TikTok (otherwise it would
        just repeat the same direct fetch).
  */
  let item: TikTokItem | null = null;
  let pageCookie: string | null = null;
  let firstErr: unknown = null;
  /*
    🔴 A STORY ASKS EVERY PAGE (owner, 2026-10-31: "make the story download in high quality … go through any path").
    A post stops at the first page that has it; a story's first page gave one 576x1024 stream. So for a story every
    page is asked at once — desktop, mobile, the plain watch URL without the share query, and the mobile page through
    the proxy when there is one — each logs the streams it offers, and the page with the best top stream (taller, then
    a higher bitrate) is used. Same pages the post path already uses, only all of them; nothing else is called.
  */
  if (isTikTokStoryUrl(resolved)) {
    const clean = cleanWatchUrl(resolved);
    const proxy = isProxyEligible("tiktok");
    const desktop = FETCH_HEADERS;
    const mobile = { ...FETCH_HEADERS, "User-Agent": MOBILE_UA };
    const plan: { name: string; url: string; headers: Record<string, string>; proxy: boolean }[] = [
      { name: "desktop", url: resolved, headers: desktop, proxy: false },
      { name: "mobile", url: resolved, headers: mobile, proxy: false },
      ...(clean ? [{ name: "desktop-clean", url: clean, headers: desktop, proxy: false }, { name: "mobile-clean", url: clean, headers: mobile, proxy: false }] : []),
      ...(proxy ? [{ name: "mobile-proxy", url: clean ?? resolved, headers: mobile, proxy: true }] : []),
    ];
    const results = await Promise.all(
      plan.map(async (p) => {
        try {
          const page = p.proxy ? await runWithForcedProxy(() => fetchPageAt(p.url, p.headers)) : await fetchPageAt(p.url, p.headers);
          const it = findItemInPage(page.html);
          return { name: p.name, item: it, pageCookie: page.pageCookie, gears: gearsOf(it), error: null as string | null };
        } catch (e) {
          firstErr ??= e;
          return { name: p.name, item: null, pageCookie: null, gears: [] as GearSummary[], error: e instanceof Error ? e.message.slice(0, 120) : String(e) };
        }
      }),
    );
    console.info("[tiktok] story pages", {
      url: resolved.slice(0, 120),
      pages: results.map((r) => ({ page: r.name, error: r.error, gears: r.gears.map((g) => `${g.width}x${g.height} ${g.codec} ${g.kbps ?? "?"}kbps`) })),
    });
    const best = results.filter((r) => r.item).sort((a, b) => compareGears(b.gears[0], a.gears[0]))[0];
    if (best?.item) {
      item = best.item;
      pageCookie = best.pageCookie;
      console.info("[tiktok] story page chosen", { page: best.name, top: best.gears[0] ?? null });
    }
  }
  for (const a of item ? [] : tiktokPageAttempts(resolved, isProxyEligible("tiktok"))) {
    try {
      const page = a.proxy ? await runWithForcedProxy(() => fetchPage(a.headers)) : await fetchPage(a.headers);
      item = findItemInPage(page.html);
      pageCookie = page.pageCookie;
      break;
    } catch (e) {
      firstErr ??= e;
    }
  }
  if (!item) throw firstErr ?? new ExtractionError("TikTok item missing");
    const isPhoto = !item.video && !!item.imagePost?.images?.length;
    const video = item.video;
    const createTime = item.createTime ? Number(item.createTime) : null;
    const firstImage =
      item.imagePost?.images?.[0]?.imageURL?.urlList?.find((u) =>
        u.startsWith("http"),
      ) ?? null;

    return {
      id: item.id || crypto.randomUUID(),
      platform: platform.id,
      platformName: platform.name,
      sourceUrl: url,
      title: item.desc?.trim() || (isPhoto ? "TikTok photos" : "TikTok video"),
      description: item.desc?.trim() || null,
      thumbnail: video?.cover || video?.originCover || firstImage,
      durationSeconds: video?.duration ?? null,
      creator: item.author?.nickname || item.author?.uniqueId || null,
      creatorHandle: item.author?.uniqueId || null,
      creatorAvatar: item.author?.avatarMedium || item.author?.avatarThumb || null,
      uploadDate:
        createTime && Number.isFinite(createTime)
          ? new Date(createTime * 1000).toISOString().slice(0, 10)
          : null,
      viewCount: item.stats?.playCount ?? null,
      likeCount: item.stats?.diggCount ?? null,
      webpageUrl: resolved,
      formats: isPhoto ? buildImageFormats(item, pageCookie) : buildFormats(item, pageCookie),
      extractor: "tiktok",
    };
}

export const tiktokExtractor: Extractor = {
  name: "tiktok",
  canHandle(_url: string, platform: PlatformId) {
    return platform === "tiktok";
  },
  async extract(url: string): Promise<VideoMetadata> {
    const platform = detectPlatform(url);

    /*
      RACE TikWM and native, don't chain them (owner, 2026-08-16: "tiktok
      still delays a lot to fetch" — a repeat complaint after the earlier
      round of timeout fixes).

      Measured LIVE against tikwm.com's own API, independent of anything in
      this codebase: 9, 11, 14, then 16 seconds across four back-to-back
      calls — getting slower, not settling. That is the free third-party
      service this extractor was calling FIRST and awaiting in full (up to
      TIKWM_TIMEOUT_MS) before native ever got a turn. Serially, a slow TikWM
      call added its ENTIRE duration on top of whatever native takes; the
      worst case was their SUM.

      Racing them removes that stacking — the worst case becomes whichever
      route is slower, not both added together. `nativeExtract` still often
      fails outright from a datacenter IP (the reason TikWM was made primary
      in the first place — see the removed comment this replaced), and
      `extractorFetch` already retries it through the residential proxy on a
      detected block, so this costs one extra outbound request in the common
      case and nothing in reliability: both routes still run, and whichever
      answers first wins.

      Resolving the short link up front so BOTH routes get the canonical watch
      URL (TikWM occasionally 404s a `vt.tiktok.com` link it would resolve fine).
    */
    let canonical = url;
    try {
      canonical = await resolveUrl(url);
    } catch {
      /* keep the original; TikWM handles most short links itself */
    }

    /*
      🔴 EVERY FETCH SAYS HOW EACH ROUTE DID (owner, 2026-10-14: "Tiktok post
      find it difficult to fetch … my railway always show native tiktok fail
      then it use the fall back tikwm"). Native's REASON was only logged when
      both routes failed, so a native that failed on every request behind a
      working TikWM left no trace of why — and "why" decides the fix: a
      stateless 200 page (datacenter IP not trusted), a 403/429, or the 8 s
      timeout each need a different one. One line per route, with its time.
    */
    const t0 = Date.now();
    const tag = { url: canonical.slice(0, 120) };
    const viaApi = tikwmExtract(canonical, platform).then(
      (r) => r ?? Promise.reject(new ExtractionError("TikWM returned no usable media")),
    );
    const viaNative = nativeExtract(canonical, platform);
    viaApi.then(
      () => console.info("[tiktok] tikwm ok", { ms: Date.now() - t0, ...tag }),
      (e: unknown) => console.warn("[tiktok] tikwm failed", { ms: Date.now() - t0, reason: e instanceof Error ? e.message.slice(0, 200) : String(e), ...tag }),
    );
    viaNative.then(
      () => console.info("[tiktok] native ok", { ms: Date.now() - t0, ...tag }),
      (e: unknown) => console.warn("[tiktok] native failed", { ms: Date.now() - t0, reason: e instanceof Error ? e.message.slice(0, 200) : String(e), ...tag }),
    );

    try {
      // The rule and its measurements: `preferTikTokRoute` above (2026-10-08; it
      // replaced 2026-09-28's "TikWM preferred", which predates the cookie fix).
      /*
        A STORY waits for both routes and keeps the better file (owner, 2026-10-31): the story's own pages were all asked
        in nativeExtract; TikWM's file is compared by its real bitrate (hd_size over duration) against the native top
        stream, and wins only when clearly higher (20 %) — native is the faster file host (preferTikTokRoute).
      */
      if (isTikTokStoryUrl(canonical)) {
        const [api, native] = await Promise.allSettled([viaApi, viaNative]);
        const n = native.status === "fulfilled" ? native.value : null;
        const t = api.status === "fulfilled" ? api.value : null;
        const nKbps = n?.formats.find((x) => x.kind === "video")?.tbr ?? null;
        const tKbps = t ? (tikwmTopKbps.get(t) ?? null) : null;
        const useTikwm = !!t && (!n || (tKbps !== null && nKbps !== null && tKbps > nKbps * 1.2));
        console.info("[tiktok] story route", { native: n ? { top: n.formats[0]?.resolution ?? null, kbps: nKbps } : null, tikwm: t ? { kbps: tKbps } : null, chosen: useTikwm ? "tikwm" : n ? "native" : "none", ...tag });
        if (useTikwm && t) return t;
        if (n) return n;
      }
      return await preferTikTokRoute(viaApi, viaNative, NATIVE_GRACE_MS, canonical);
    } catch (err) {
      /*
        Both routes failed — the registry falls back to yt-dlp from here, same
        as before. Say WHY each one failed (2026-09-13): `Promise.any` hands
        back an AggregateError whose `errors` hold the two rejections, and
        this message used to drop both. The native route was failing silently
        for days behind a TikWM that answered; the first time anybody could
        see the reason was when TikWM stopped answering too.
      */
      const reasons =
        err instanceof AggregateError
          ? err.errors.map((e) => (e instanceof Error ? e.message : String(e))).join(" | ")
          : err instanceof Error
            ? err.message
            : String(err);
      throw new ExtractionError(`TikTok extraction failed on all direct routes [tikwm/native: ${reasons}]`);
    }
  },
};
