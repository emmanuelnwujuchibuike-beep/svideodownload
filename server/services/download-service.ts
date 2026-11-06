import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

import { isTooLarge } from "@/lib/downloads/size-cap";
import { getCachedMetadata, getMetadata } from "@/server/extractors";
import type { MediaFormat, MediaKind, VideoMetadata } from "@/types";

import { audioDonorCandidates, audioMuxInputArgs, donorAudioArgs, hevcDelivery, isHevcCodec, MAX_DONOR_PROBES, muxVideoArgs } from "./audio-donor";
import { getOrProduce, type DownloadResult } from "./download-cache";
import { downloadTelegramMedia, downloadTelegramStream } from "./telegram-mtproto";
import { prepareDownload, YtDlpError } from "./ytdlp-service";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

/**
 * Orchestrates a download: prefers the fast direct-CDN proxy path produced by a
 * custom extractor, and falls back to the yt-dlp pipeline otherwise.
 */

const PROXY_TIMEOUT_MS = Number(process.env.PROXY_DOWNLOAD_TIMEOUT_MS || 20_000);

/*
  🔴 Every ffmpeg child process below (the codec probe, the H.264 transcode,
  the downscale) previously had NO execution timeout at all — unlike every
  yt-dlp subprocess in ytdlp-service.ts, which has always had one (see
  `runYtDlp`'s hard timeout, `runDownloadProcess`'s idle timeout). If the
  source CDN throttled or stalled mid-stream — exactly what a datacenter IP
  hitting TikTok/Facebook/Instagram can trigger — ffmpeg would simply hang,
  and the request never resolved: no error, no fallback, nothing shown beyond
  "Preparing... this is taking longer than expected" forever (owner,
  2026-08-16: "high top two quality video download still glitches, it doesnt
  download"). TikTok's top-ranked formats are the ones most likely to hit
  this path (needsCodecCheck below), since its own bitrate tiers don't expose
  a trustworthy codec and are routed through the probe/transcode either way.

  Both timers are IDLE timeouts (reset on every chunk of ffmpeg output), the
  same shape as `runDownloadProcess`'s: a genuinely long transcode keeps
  succeeding as long as it's making progress, and only a stream that's
  actually stopped moving gets killed. Once ffmpeg can fail fast instead of
  hanging forever, `resolveDownload`'s own existing fallback chain (yt-dlp,
  then a rescue H.264 stream) actually gets a chance to run.
*/
const FFMPEG_PROBE_TIMEOUT_MS = Number(process.env.FFMPEG_PROBE_TIMEOUT_MS || 10_000);
const FFMPEG_IDLE_TIMEOUT_MS = Number(process.env.FFMPEG_IDLE_TIMEOUT_MS || 120_000);

/*
  🔴 The raw-proxy path had the SAME class of bug as the ffmpeg spawns above,
  in a different shape (owner, 2026-08-16: "download on tiktok loads
  forever"). `PROXY_TIMEOUT_MS` only bounds the wait for `fetch()` to
  RESOLVE — which happens the moment response HEADERS arrive, not when the
  body finishes. `proxyDownload` then handed `res.body` straight back as the
  stream Next.js pipes to the browser, with nothing watching it afterward. A
  source that starts responding (headers arrive fine) and then stalls or
  throttles mid-body — the exact behavior a datacenter IP can trigger — hung
  forever with the timeout already spent and gone. This is very likely the
  DOMINANT path for TikTok specifically now: the H.264-first format ordering
  (see tiktok.ts) means most TikTok downloads probe as h264 and take this
  exact raw-proxy route rather than the ffmpeg transcode path above.
*/
const PROXY_STREAM_IDLE_TIMEOUT_MS = Number(process.env.PROXY_STREAM_IDLE_TIMEOUT_MS || 30_000);

/**
 * Wraps a body stream so a source that stops sending bytes errors out after
 * `idleMs` of silence, instead of the response staying open indefinitely.
 * Idle, not a hard wall — reset on every chunk — so a large, healthy,
 * continuously-flowing file is never cut off.
 */
function withIdleTimeout(stream: ReadableStream<Uint8Array>, idleMs: number): ReadableStream<Uint8Array> {
  let timer: NodeJS.Timeout;
  const stalled = () => new YtDlpError("download stalled", "TIMEOUT");
  const ts = new TransformStream<Uint8Array, Uint8Array>({
    start(controller) {
      timer = setTimeout(() => controller.error(stalled()), idleMs);
    },
    transform(chunk, controller) {
      clearTimeout(timer);
      controller.enqueue(chunk);
      timer = setTimeout(() => controller.error(stalled()), idleMs);
    },
    flush() {
      clearTimeout(timer);
    },
  });
  // Errors surfaced via controller.error() above already propagate to the
  // readable side (what the caller consumes); this catch only exists so a
  // source-stream failure (not our timeout) doesn't become an unhandled
  // rejection — pipeTo cancels the source reader either way.
  stream.pipeTo(ts.writable).catch(() => clearTimeout(timer));
  return ts.readable;
}

const PRIVATE_HOST = /^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?fc00:|\[?fe80:)/i;

function contentTypeFor(ext: string): string {
  switch (ext) {
    case "mp3":
      return "audio/mpeg";
    case "m4a":
      return "audio/mp4";
    case "mp4":
      return "video/mp4";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    default:
      return "application/octet-stream";
  }
}

/** Streams a custom-extractor direct URL straight through (no yt-dlp/ffmpeg). */
async function proxyDownload(format: MediaFormat): Promise<DownloadResult> {
  const target = format.directUrl!;
  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    throw new YtDlpError("invalid direct url", "DOWNLOAD_FAILED");
  }
  // Defense-in-depth: these URLs come from our own extractor, but never proxy
  // to non-https or private hosts.
  if (parsed.protocol !== "https:" || PRIVATE_HOST.test(parsed.hostname)) {
    throw new YtDlpError("blocked direct url", "DOWNLOAD_FAILED");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(target, {
      headers: format.httpHeaders ?? {},
      redirect: "follow",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok || !res.body) {
    throw new YtDlpError(`proxy responded ${res.status}`, "DOWNLOAD_FAILED");
  }

  // Defensive, zero-cost check: a "video" request whose source unexpectedly
  // serves an audio container must never be silently accepted as a working
  // download — better to throw here (the caller falls back to yt-dlp) than
  // save a file that plays with no picture.
  const contentType = res.headers.get("content-type") || "";
  if (format.kind === "video" && /^audio\//i.test(contentType)) {
    throw new YtDlpError("source served audio-only content for a video request", "DOWNLOAD_FAILED");
  }

  return {
    stream: withIdleTimeout(res.body as ReadableStream<Uint8Array>, PROXY_STREAM_IDLE_TIMEOUT_MS),
    ext: format.ext,
    contentType: contentTypeFor(format.ext),
    filesize: Number(res.headers.get("content-length")) || 0,
  };
}

/**
 * Transcodes a direct CDN URL to H.264/AAC MP4 with ffmpeg. Used for the
 * Facebook/Instagram fallback, whose direct streams are often VP9 (audio-only
 * on iOS). Already-H.264 streams are remuxed; only VP9/AV1 is re-encoded.
 * Result is cached so a clip is only processed once.
 *
 * "Remuxed" now means remuxed. This docstring used to claim the H.264 branch
 * cost "no quality loss" while the arguments below re-encoded the AUDIO to
 * 128 kbps on every path, measured at −47% on a 240 kbps source. Both streams
 * are copied when the container already holds what we are producing — see the
 * note on `audioArgs`.
 */
function headerArgFor(format: MediaFormat): string[] {
  if (!format.httpHeaders) return [];
  const h = Object.entries(format.httpHeaders)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\r\n");
  return h ? ["-headers", h] : [];
}

/**
 * Codec probes, memoised per direct URL (owner, carried over from 2026-08-09:
 * "probe+cache per directUrl").
 *
 * ── What this actually saves ─────────────────────────────────────────────────
 * The probe spawns ffmpeg and opens a network connection to the CDN to read a
 * container header. That is fast, but it is not free, and it was being paid
 * more than once for the same bytes in three real situations:
 *
 *   • the fast path probes, decides the stream is NOT H.264, and hands the
 *     codec to `transcodeToH264` — which is already threaded through, but any
 *     other caller re-probes;
 *   • a retry (the client retries up to 3 times) re-probes the same URL;
 *   • a batch — every photo/clip of one post — probes siblings back-to-back.
 *
 * ── Why the TTL is short ─────────────────────────────────────────────────────
 * These URLs are signed and expire, and a stale "h264" answer for a URL that has
 * since died is harmless (the fetch fails and falls through to the validated
 * path) but a stale answer that outlives a URL's replacement is pointless. Ten
 * minutes comfortably covers a retry storm and a batch without pretending to be
 * a persistent cache.
 *
 * Bounded so a long-running worker cannot grow this without limit.
 */
const CODEC_TTL_MS = 10 * 60_000;
const CODEC_CACHE_MAX = 500;
/**
 * What one probe learned about a source.
 *
 * 🔴 The AUDIO codec is recorded too, and it is not a curiosity — see
 * `transcodeToH264`. The probe already reads it out of the same ffmpeg output;
 * only the regex was throwing it away.
 */
export interface ProbedCodecs {
  video: string | null;
  audio: string | null;
  /**
   * The AAC profile ffmpeg printed in parentheses — "LC", "HE-AAC",
   * "HE-AACv2" — or null when it printed none / the audio is not AAC. Read
   * for one decision: HE-AAC is never delivered as-is (see `isHeAac`).
   */
  audioProfile: string | null;
}

/**
 * ── 🔴 HE-AAC IS NOT "ALREADY FINE" (owner, 2026-09-13) ─────────────────────
 *
 * "Some downloads' audio is altered halfway and stops and continues,
 * especially TikTok video."
 *
 * Measured on the owner's link (vt.tiktok.com/ZSqyp7REt): the rendition every
 * member gets — TikWM's H.264 re-encode, streamed byte-for-byte — carries
 * `aac (HE-AACv2) 44100 Hz stereo 16 kb/s`; the HEVC one carries HE-AACv2 at
 * 32 kb/s. Decoded with ffmpeg, both are continuous — no gaps, no silence, the
 * high band present in every second. The dropouts are not in the file. They
 * are what a phone's gallery player does with HE-AACv2: SBR (the top octave is
 * reconstructed from side data) plus parametric stereo, and often signalled
 * implicitly, so a decoder that does not detect them plays the muffled
 * half-rate core, then switches when it does — "altered halfway, stops and
 * continues", in the owner's words.
 *
 * So HE-AAC audio is re-encoded to plain AAC-LC on delivery, with the video
 * copied untouched. That costs one audio pass — under a second for a
 * TikTok clip — and buys a file every decoder plays the same way. It does NOT
 * raise the quality ceiling: 16 kb/s in is 16 kb/s of information out. The
 * ceiling only rises with TikTok's own renditions, which need the page's
 * session cookie at the CDN and a residential IP — a separate change.
 *
 * The 2026-08-31 rule below ("do not re-encode audio that is already fine")
 * still holds for AAC-LC. HE-AAC is the case it did not know about.
 */
function isHeAac(probed: Pick<ProbedCodecs, "audio" | "audioProfile">): boolean {
  return probed.audio === "aac" && /he-aac/i.test(probed.audioProfile ?? "");
}

const codecCache = new Map<string, { codecs: ProbedCodecs; at: number }>();

function cachedCodec(url: string): ProbedCodecs | undefined {
  const hit = codecCache.get(url);
  if (!hit) return undefined;
  if (Date.now() - hit.at > CODEC_TTL_MS) {
    codecCache.delete(url);
    return undefined;
  }
  return hit.codecs;
}

function rememberCodec(url: string, codecs: ProbedCodecs): void {
  codecCache.set(url, { codecs, at: Date.now() });
  // Oldest-first eviction — Map preserves insertion order.
  while (codecCache.size > CODEC_CACHE_MAX) {
    const oldest = codecCache.keys().next().value;
    if (oldest === undefined) break;
    codecCache.delete(oldest);
  }
}

/** Probes a remote URL's codecs via ffmpeg (always available). Memoised. */
async function probeUrlCodecs(format: MediaFormat): Promise<ProbedCodecs> {
  const url = format.directUrl;
  if (url) {
    const hit = cachedCodec(url);
    if (hit !== undefined) return hit;
  }
  let codecs = await runCodecProbe(format);
  /*
    🔴 ONE RETRY WHEN THE PROBE LEARNED NOTHING (audited 2026-08-31).

    A null answer is not "this is not H.264" — it is "we did not find out", and
    the two were being treated identically. The caller reads not-h264 as "must
    re-encode", so a probe that merely TIMED OUT (10s, against a throttled CDN)
    silently pushed a perfectly good H.264 source through libx264 -crf 23.
    Measured on a 9.2 Mbps source: 4.9 Mbps out, a 47% bitrate cut caused by a
    network hiccup rather than by anything about the file.

    The probe reads a container header — a few KB — so one retry is far cheaper
    than the full re-encode it avoids, and it only ever runs on the path that
    was about to do that re-encode anyway.
  */
  if (!codecs.video && format.directUrl) {
    codecs = await runCodecProbe(format);
  }
  if (url) rememberCodec(url, codecs);
  return codecs;
}


/** A rendition of the same post that carries the sound the chosen file lacks (audio-donor.ts). */
interface AudioDonor {
  format: MediaFormat;
  codecs: ProbedCodecs;
}

/**
 * The first rendition of this post that HAS audio, probed in audioDonorCandidates' order (header reads, memoised) —
 * null when none does (a genuinely silent post, or no sibling reachable): the caller then delivers the picture as before.
 */
async function findAudioDonor(formats: readonly MediaFormat[], chosen: MediaFormat): Promise<AudioDonor | null> {
  for (const candidate of audioDonorCandidates(formats, chosen).slice(0, MAX_DONOR_PROBES)) {
    const codecs = await probeUrlCodecs(candidate);
    if (codecs.audio) return { format: candidate, codecs };
  }
  return null;
}

/**
 * 🔴 A picture with NO sound (owner, 2026-10-30: "some tiktok video doesn't download with sound"): when the probe of the
 * chosen file found a video stream and no audio stream, the donor that supplies the post's sound. A probe that learned
 * nothing (no video either) is not "silent" — it is unknown, and is left to the paths that already handle it.
 */
async function audioDonorIfSilent(formats: readonly MediaFormat[], chosen: MediaFormat, probed: ProbedCodecs): Promise<AudioDonor | null> {
  if (!probed.video || probed.audio) return null;
  return findAudioDonor(formats, chosen);
}

function runCodecProbe(format: MediaFormat): Promise<ProbedCodecs> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(
        FFMPEG,
        [...headerArgFor(format), "-hide_banner", "-i", format.directUrl!],
        { windowsHide: true },
      );
    } catch {
      resolve({ video: null, audio: null, audioProfile: null });
      return;
    }
    let err = "";
    let settled = false;
    // A container-header probe reads a few KB and should finish in well under
    // a second — a stalled/throttled source is treated the same as "codec
    // unknown" (null), which routes the caller to the safe, validated
    // transcode path rather than hanging the whole download.
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      resolve({ video: null, audio: null, audioProfile: null });
    }, FFMPEG_PROBE_TIMEOUT_MS);
    child.stderr?.on("data", (c: Buffer) => (err += c.toString()));
    child.on("error", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ video: null, audio: null, audioProfile: null });
    });
    child.on("close", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const v = err.match(/Video:\s*([a-z0-9]+)/i);
      // Read from the SAME ffmpeg output the video codec comes from, so
      // knowing the audio codec costs nothing extra — see transcodeToH264.
      // The profile is the parenthesised token right after it:
      //   Audio: aac (HE-AACv2) (mp4a / 0x6134706D), 44100 Hz, stereo, fltp, 16 kb/s
      const a = err.match(/Audio:\s*([a-z0-9]+)(?:\s*\(([^)]+)\))?/i);
      resolve({
        video: v ? v[1]!.toLowerCase() : null,
        audio: a ? a[1]!.toLowerCase() : null,
        audioProfile: a?.[2] ? a[2]!.trim() : null,
      });
    });
  });
}

async function transcodeToH264(format: MediaFormat, knownCodec?: string | null, opts: { donor?: AudioDonor; keepHevc?: boolean } = {}): Promise<DownloadResult> {
  const key = createHash("sha256")
    .update(`vh264|${format.directUrl}${opts.donor ? `|a:${opts.donor.format.directUrl}` : ""}${opts.keepHevc ? "|hevc" : ""}`)
    .digest("hex")
    .slice(0, 40);

  // The caller has usually just probed to decide whether it could stream the
  // source raw; re-probing here would spend a second network round-trip to
  // learn the same thing.
  // Memoised per direct URL, so when the caller has already probed (the usual
  // case) this is a cache hit and costs no round trip — it just also gives us
  // the AUDIO codec, which the caller does not pass down.
  const probed = await probeUrlCodecs(format);
  const codec = (knownCodec ?? probed.video)?.toLowerCase();
  // Only a genuine H.264 stream is guaranteed to decode as VIDEO in every
  // browser — remux it as-is (fast, no quality loss). HEVC decodes fine on
  // iOS/Safari but not reliably on Chrome/Android/Windows, and TikTok's own
  // proprietary codec (bytevc1) never does; both previously being treated as
  // "safe to copy" here let them pass straight through, which plays as
  // audio-only with no picture on those devices. Everything else is re-encoded.
  const copy = codec === "h264";
  // Cap x264 threads — it otherwise spawns one per host core and OOM-kills the
  // memory-limited worker container mid-encode (see ytdlp-service transcode).
  const threads = process.env.FFMPEG_THREADS || "2";
  const videoArgs = copy
    ? ["-c:v", "copy"]
    : [
        /*
          🔴 CRF 20, NOT 23 (owner, 2026-08-31: "facebook, twitter, tiktok and
          snapchat stories and post always reduce quality even if i mark the
          highest quality").

          This branch is the COMPATIBILITY re-encode — it exists because
          bytevc1/H.265 (TikTok's top tiers) and VP9 (Facebook/Instagram) do not
          decode as video on Chrome/Android, so those cannot be passed through.
          It is unavoidable; being this lossy was not.

          It matters more than it looks, because `withQualityLadder` sorts video
          formats by HEIGHT, which overrides tiktok.ts's deliberate
          "H.264 first" ordering. So the top row a person picks — the one
          labelled 1080p — is usually the bytevc1 tier, and it lands here every
          time. "Marked the highest quality, got something softer" is exactly
          that path.

          Measured with `scripts/media-quality-audit.mjs` on a 9.2 Mbps 1080x1920
          H.264 source, `-preset veryfast`, 2 threads:

              crf 23  ->  5.03 Mbps   (-47%)   2395 ms
              crf 20  ->  7.13 Mbps   (-25%)   2307 ms
              crf 18  ->  8.6  Mbps    (-9%)   2411 ms

          Encode TIME is flat — CRF changes the rate-distortion target, not the
          work, so this costs no CPU and no extra latency. Only bytes. 20 is the
          usual "visually transparent" setting and recovers about half the loss
          for ~38% more egress on this path only; 18 was left on the table
          deliberately, since the remaining gain is small and the bandwidth is
          not.
        */
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-threads", threads,
        "-x264-params", `threads=${threads}:lookahead-threads=1`,
      ];

  /*
    🔴 DO NOT RE-ENCODE AUDIO THAT IS ALREADY FINE (audited 2026-08-31).

    The audio arguments were an unconditional `-c:a aac -b:a 128k`, including on
    the `-c:v copy` branch this function's own docstring calls "remuxed (fast,
    no quality loss)". It was lossless for the picture and lossy for the sound,
    every time, silently.

    Measured end to end with `scripts/media-quality-audit.mjs`, running these
    exact arguments over a 1080x1920 H.264 source carrying 240 kbps AAC:

        audioBitrateKbps   240  ->  128     DEGRADED -47%

    AAC in MP4 is exactly what we are producing anyway, so when the source is
    already AAC there is nothing to convert and the stream is copied through
    untouched. Anything else (Opus, Vorbis, EAC-3 — none of which belong in an
    MP4 a phone will open) still gets converted, and at 192k rather than 128k:
    a transcode of unknown-quality source audio should not also be the
    narrowest one on offer.
  */
  const audioArgs = isHeAac(probed)
    ? // HE-AAC → AAC-LC. See isHeAac. 128k is ample for a source that is
      // 16-32 kb/s of information; the point is the profile, not the rate.
      ["-c:a", "aac", "-b:a", "128k"]
    : probed.audio === "aac"
      ? ["-c:a", "copy"]
      : ["-c:a", "aac", "-b:a", "192k"];

  return getOrProduce(key, "mp4", "video/mp4", (finalPath) =>
    new Promise<void>((resolve, reject) => {
      const args = [
        ...(opts.donor
          ? // the picture from this file, the sound from the donor (audio-donor.ts) — 0:v:0 still mandatory
            audioMuxInputArgs({ url: format.directUrl!, headerArgs: headerArgFor(format) }, { url: opts.donor.format.directUrl!, headerArgs: headerArgFor(opts.donor.format) }, threads)
          : [
              ...headerArgFor(format),
              "-threads", threads,
              "-i",
              format.directUrl!,
              // A VIDEO stream is mandatory — without this, an audio-only source
              // "succeeds" and ships an audio-only mp4 the user saved as a video.
              // Requiring 0:v:0 makes that impossible; audio stays optional.
              "-map", "0:v:0",
              "-map", "0:a:0?",
            ]),
        // an HEVC picture is copied untouched for a device that plays it (tagged hvc1) — with a donor, or with HE-AAC sound
        ...(opts.donor || opts.keepHevc ? muxVideoArgs(codec ?? null, !!opts.keepHevc, threads) : videoArgs),
        // 2026-10-30: with a donor, the DONOR's audio codec decides (same rule as audioArgs — audio-donor.ts donorAudioArgs)
        ...(opts.donor ? donorAudioArgs(opts.donor.codecs) : audioArgs),
        "-movflags",
        "+faststart",
        "-y",
        finalPath,
      ];
      let child;
      try {
        child = spawn(FFMPEG, args, { windowsHide: true });
      } catch {
        reject(new YtDlpError("ffmpeg not found", "DOWNLOAD_FAILED"));
        return;
      }
      let err = "";
      let settled = false;
      // Idle timeout, not a hard wall — see the module-level note on
      // FFMPEG_IDLE_TIMEOUT_MS. Reset on every stderr chunk, which ffmpeg
      // emits continuously (its own progress line) while actively encoding;
      // only a source that's genuinely stopped advancing gets killed.
      let idleTimer: NodeJS.Timeout;
      const resetIdle = () => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          child.kill("SIGKILL");
          reject(new YtDlpError("transcode stalled", "TIMEOUT"));
        }, FFMPEG_IDLE_TIMEOUT_MS);
      };
      resetIdle();
      child.stderr.on("data", (c: Buffer) => {
        if (err.length < 2000) err += c.toString();
        resetIdle();
      });
      child.on("error", (e: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(idleTimer);
        reject(new YtDlpError(e.message, "DOWNLOAD_FAILED"));
      });
      child.on("close", (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(idleTimer);
        if (code === 0) resolve();
        else reject(new YtDlpError(`transcode failed: ${err.slice(-300)}`, "DOWNLOAD_FAILED"));
      });
    }),
  );
}

/**
 * Downscales+re-encodes a direct-URL source to `maxHeight` — used for the
 * synthesized lower-quality tiers (see quality-ladder.ts), so "smaller file"
 * is always a real, working, smaller video. This doubles as validation: a
 * source that lacks a real, decodable video track fails loudly here (a
 * catchable error resolveDownload falls back from) instead of silently
 * producing an audio-only file, unlike a raw proxy passthrough.
 */
async function downscaleTo(format: MediaFormat, maxHeight: number, donor?: AudioDonor): Promise<DownloadResult> {
  const key = createHash("sha256")
    .update(`vh${maxHeight}|${format.directUrl}${donor ? `|a:${donor.format.directUrl}` : ""}`)
    .digest("hex")
    .slice(0, 40);

  // Cap x264 threads — see transcodeToH264 above.
  const threads = process.env.FFMPEG_THREADS || "2";

  return getOrProduce(key, "mp4", "video/mp4", (finalPath) =>
    new Promise<void>((resolve, reject) => {
      const args = [
        ...(donor
          ? // a tier made from a SILENT rendition takes the post's sound from the donor (audio-donor.ts)
            audioMuxInputArgs({ url: format.directUrl!, headerArgs: headerArgFor(format) }, { url: donor.format.directUrl!, headerArgs: headerArgFor(donor.format) }, threads)
          : [
              ...headerArgFor(format),
              "-threads", threads,
              "-i",
              format.directUrl!,
              // Video stream required (see transcodeToH264) — audio-only can't pass.
              "-map", "0:v:0",
              "-map", "0:a:0?",
            ]),
        // Never scale UP — only clamps a source that's already taller than
        // maxHeight. NOTE: no shell is involved (spawn takes argv directly),
        // so this is ffmpeg's OWN filtergraph syntax, not shell quoting —
        // quotes here would be passed through literally as part of the value
        // (which is what silently broke this before: ffmpeg failed to parse
        // the filter and produced a near-empty file rather than a real
        // video). ffmpeg needs the comma inside min(...) escaped with a
        // backslash because a bare comma chains to a NEW filter.
        "-vf", `scale=-2:min(${maxHeight}\\,ih)`,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "26",
        "-threads", threads,
        "-x264-params", `threads=${threads}:lookahead-threads=1`,
        "-c:a", "aac", "-b:a", "96k",
        "-movflags", "+faststart",
        "-y",
        finalPath,
      ];
      let child;
      try {
        child = spawn(FFMPEG, args, { windowsHide: true });
      } catch {
        reject(new YtDlpError("ffmpeg not found", "DOWNLOAD_FAILED"));
        return;
      }
      let err = "";
      let settled = false;
      // Same idle-timeout shape as transcodeToH264 above.
      let idleTimer: NodeJS.Timeout;
      const resetIdle = () => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          child.kill("SIGKILL");
          reject(new YtDlpError("downscale stalled", "TIMEOUT"));
        }, FFMPEG_IDLE_TIMEOUT_MS);
      };
      resetIdle();
      child.stderr.on("data", (c: Buffer) => {
        if (err.length < 2000) err += c.toString();
        resetIdle();
      });
      child.on("error", (e: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(idleTimer);
        reject(new YtDlpError(e.message, "DOWNLOAD_FAILED"));
      });
      child.on("close", (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(idleTimer);
        if (code === 0) resolve();
        else reject(new YtDlpError(`downscale failed: ${err.slice(-300)}`, "DOWNLOAD_FAILED"));
      });
    }),
  );
}

/**
 * The best H.264 rendition of the same post, for a device that can't play the HEVC one it picked (owner, 2026-11-06).
 * Only a whole-post video (never one slide of a carousel), never the picked format itself, tallest first, then the
 * higher bitrate, then the bigger file. Null when the post has none: the caller then keeps the original.
 */
export function playableH264Sibling(formats: readonly MediaFormat[], picked: MediaFormat): MediaFormat | null {
  // "720p", "576x1024": the last number is the height
  const height = (f: MediaFormat) => Number(/(\d+)p?\s*$/i.exec(f.resolution ?? "")?.[1] ?? 0) || 0;
  const candidates = formats.filter(
    (f) => f.kind === "video" && f.formatId !== picked.formatId && (f.vcodec ?? "").toLowerCase() === "h264" && !f.isSeparateItem && !!f.directUrl,
  );
  candidates.sort((a, b) => height(b) - height(a) || (b.tbr ?? 0) - (a.tbr ?? 0) || (b.filesize ?? 0) - (a.filesize ?? 0));
  return candidates[0] ?? null;
}

function findFormat(
  meta: VideoMetadata,
  formatId: string,
  kind: MediaKind,
): MediaFormat | undefined {
  return (
    meta.formats.find((f) => f.formatId === formatId) ??
    meta.formats.find((f) => f.kind === kind)
  );
}

/** Refused on size before a byte moved — see lib/downloads/size-cap.ts. */
export class DownloadTooLargeError extends Error {
  constructor(readonly bytes: number) {
    super("download too large");
  }
}

export interface ResolvedDownload extends DownloadResult {
  title: string;
}

/**
 * Resolves a download for (url, formatId, kind). Uses cached metadata when
 * present so the common path (user just previewed the video) involves no extra
 * extraction. Returns a proxy stream for direct-URL formats, else yt-dlp.
 */
/** What the CLIENT can decode, which the server cannot work out for itself. */
export interface DownloadClientCapabilities {
  /** The browser positively claims HEVC/H.265 playback (lib/media/hevc-support). */
  clientPlaysHevc?: boolean;
  /**
   * The caller's size cap (lib/downloads/size-cap.ts). Checked against the
   * metadata's filesize BEFORE any transfer starts — measured 2026-10-06: a
   * 750 MB Telegram video otherwise spent 2+ minutes on Telegram I/O (and the
   * buffered fallback pulls the whole file to disk) before the cap could see it.
   */
  maxBytes?: number;
}

/**
 * 🔴 THE ORIGINAL HEVC GOES TO EVERY DEVICE (owner, 2026-10-30: "Send the original HEVC to everyone (fast and full
 * quality)" — "I don't want anything that breaks down quality and consume time"). The browser's canPlayType answer
 * (`clientPlaysHevc`) used to decide, and a "no" re-encoded the whole picture: 89 s before the first byte and a 121 MB
 * file for a 4:45 TikTok (32 MB original), measured on production — and when that encode failed, the rescue handed out
 * the 576p H.264 sibling ("TikTok downloads in low quality even if I select high quality"). Every iPhone and Mac plays
 * HEVC, and most Android and Windows players do; the owner accepted that some old devices may not. VP9, AV1 and a
 * codec the probe can't name still convert — almost nothing plays those.
 */
const HEVC_TO_EVERY_DEVICE = true;

export async function resolveDownload(
  url: string,
  formatId: string,
  kind: MediaKind,
  fallbackTitle: string,
  caps: DownloadClientCapabilities = {},
): Promise<ResolvedDownload> {
  const meta = (await getCachedMetadata(url)) ?? (await getMetadata(url));
  const title = meta.title || fallbackTitle;
  const playsHevc = HEVC_TO_EVERY_DEVICE || !!caps.clientPlaysHevc;
  const format = findFormat(meta, formatId, kind);
  if (caps.maxBytes !== undefined && isTooLarge(format?.filesize, caps.maxBytes)) {
    throw new DownloadTooLargeError(format!.filesize!);
  }

  // Authenticated Telegram (private / Story) media has no public URL to proxy and
  // yt-dlp can't reach it — download it through the worker's MTProto client.
  // STREAM it so the browser gets bytes + progress immediately (no long "preparing"
  // wait); fall back to the buffered, cached path if the stream can't be set up.
  if (format?.telegramRef) {
    const ref = format.telegramRef;
    try {
      return { ...(await downloadTelegramStream(ref)), title };
    } catch {
      const key = createHash("sha256").update(`tg|${JSON.stringify(ref)}|${format.ext}`).digest("hex").slice(0, 40);
      const result = await getOrProduce(key, format.ext, contentTypeFor(format.ext), (finalPath) =>
        downloadTelegramMedia(ref, finalPath),
      );
      return { ...result, title };
    }
  }

  const hasDirect = !!format?.directUrl && format.kind === kind;

  // A synthesized lower-quality tier (see quality-ladder.ts) always goes
  // through ffmpeg to actually produce a smaller file — which also validates
  // the source: a source with no real video track fails loudly here instead
  // of silently shipping an audio-only "video" the way a raw proxy would. No
  // fallback to the raw stream — that would defeat the entire point.
  if (hasDirect && format!.transcodeMaxHeight) {
    // a tier made from a SILENT rendition (TikTok's adaptive tiers) takes the post's sound from a sibling (audio-donor.ts)
    const donor = await audioDonorIfSilent(meta.formats, format!, await probeUrlCodecs(format!));
    return { ...(await downscaleTo(format!, format!.transcodeMaxHeight, donor ?? undefined)), title };
  }

  // Platforms whose direct-URL video streams aren't reliably H.264 — the only
  // codec guaranteed to decode as VIDEO in every browser — are always probed
  // and normalized via ffmpeg instead of proxied raw. Facebook/Instagram/
  // Threads commonly serve VP9; TikTok's own bitrate tiers don't expose a
  // trustworthy codec field (see buildFormats) and its "highest quality"/HD
  // tier is sometimes a proprietary codec that plays as audio-only with no
  // picture. Other direct-URL platforms (X/Pinterest/Vimeo/Snapchat) have
  // always been observed serving plain H.264 and keep the faster raw-proxy path.
  const needsCodecCheck = kind === "video" && ["facebook", "instagram", "threads", "tiktok"].includes(meta.platform);

  if (hasDirect && needsCodecCheck) {
    /*
      ── The fast path (owner, 2026-08-09: "TikTok download takes too long, I
         want it to be below 2 to 3 seconds") ─────────────────────────────────

      Every TikTok/Facebook/Instagram/Threads video went through
      `transcodeToH264`, and even in its best case — a genuine H.264 source, so
      `-c copy` with no re-encode — that still pulls the ENTIRE file to the
      worker's disk before the first byte reaches the browser. Measured on a
      7-second Facebook clip: 11.8 seconds. The transfer was never the slow
      part; waiting for a complete server-side copy was.

      The probe is what makes skipping it safe. It reads the container header
      only (a fraction of a second) and, crucially, a non-null result comes from
      ffmpeg's own `Video: <codec>` line — so "h264" is positive proof that a
      real video stream exists. That is exactly the assurance the transcode was
      standing in for, which is why proxying raw here does NOT reintroduce the
      audio-only bug: the old raw path was unvalidated, and this one is not.

      So: genuine H.264 streams straight through and starts immediately;
      anything else (HEVC, TikTok's bytevc1, a source with no video track at
      all) still goes the long way round and is re-encoded.
    */
    const probedCodecs = await probeUrlCodecs(format!);
    const probed = probedCodecs.video?.toLowerCase() ?? null;
    /*
      🔴 A PICTURE WITH NO SOUND (owner, 2026-10-30: "some tiktok video doesn't download with sound").
      TikTok's tallest tiers are now adaptive, video-only streams — our "Best quality" row — so every fast path below
      would have shipped them silent (the raw proxy as-is, the transcode with its optional `0:a:0?`). The sound is taken
      from another rendition of the same post and laid under the full-quality picture (audio-donor.ts); an iPhone keeps
      the HEVC picture untouched. If that fails, the paths below still deliver the picture rather than nothing.
    */
    const donor = await audioDonorIfSilent(meta.formats, format!, probedCodecs);
    if (donor) {
      try {
        return { ...(await transcodeToH264(format!, probed, { donor, keepHevc: playsHevc && isHevcCodec(probed) })), title };
      } catch {
        // fall through — a picture without sound beats no file
      }
    }
    /*
      🔴 The raw fast path is for a file that plays as-is. H.264 video with
      HE-AAC audio is not one (see isHeAac): it takes the remux below instead,
      where the video is still copied and only the audio is re-encoded. The
      probe already read the audio line, so this decision costs nothing.
    */
    const heAac = isHeAac(probedCodecs);
    if (probed === "h264" && !heAac) {
      try {
        return { ...(await proxyDownload(format!)), title };
      } catch {
        // The direct URL died between the probe and the fetch — fall through to
        // the validated path rather than failing the download.
      }
    }

    /*
      ── HEVC STRAIGHT THROUGH, WHEN THE DEVICE ASKED FOR IT ─────────────────

      Owner, 2026-09-03: "make sure no quality is lost in best quality and also
      the preparing doesnt take time."

      Those only conflict because of the re-encode. TikTok's top tier IS
      bytevc1/H.265; turning it into H.264 costs a full server-side download
      plus a full encode before the browser sees a byte, and 9-25% of the source
      bitrate at CRF 20 (transcodeToH264's own measurements). The original bytes
      are already the best quality that exists, so when the device can decode
      them there is nothing to trade: raw is both faster and better.

      🔴 THREE THINGS MAKE THIS SAFE, and removing any one reintroduces the
      audio-only bug the note above is about:

        1. The DEVICE plays it — every device now, by the owner's choice (HEVC_TO_EVERY_DEVICE above). Before
           that: `clientPlaysHevc` is the browser's own
           `canPlayType` answer, not a user-agent guess, and it is a
           conservative proxy for the gallery app that will really open the
           file. Absent ⇒ re-encode, exactly as today.
        2. The PROBE confirmed a real HEVC video stream. `probed` comes from
           ffmpeg's own "Video: <codec>" line, so this is positive proof of a
           decodable picture — the same assurance that makes the h264 fast path
           above safe. A null probe (no video track at all) never reaches here.
        3. It is HEVC ONLY. VP9, bytevc1 with no readable codec, and everything
           else still take the long, validated road.
    */
    /*
      🔴 NEVER A FILE THAT PLAYS ONLY SOUND (owner, 2026-11-06: "When I download this link in the highest quality [it]
      plays only sound … make the highest quality button only download the one that can play"). A device whose browser
      said it can't decode HEVC (`clientPlaysHevc` false) gets the post's own H.264 copy when there is one: fast, sent
      byte for byte, and it plays. No conversion is started (owner: "Don't turn on any slow low quality path that was
      off"). An HEVC device keeps the full-quality original below, and with no H.264 copy nothing changes.
    */
    if (!caps.clientPlaysHevc && isHevcCodec(probed)) {
      const playable = playableH264Sibling(meta.formats, format!);
      if (playable) {
        try {
          return { ...(await proxyDownload(playable)), title };
        } catch {
          // its link died: the original goes below, as before
        }
      }
    }
    // Raw HEVC only when its audio is not HE-AAC either — the same rule as the
    // H.264 fast path. With HE-AAC sound only the SOUND is converted (audio-donor.ts hevcDelivery).
    const hevc = hevcDelivery(playsHevc, probed, heAac);
    if (hevc === "raw") {
      try {
        return { ...(await proxyDownload(format!)), title };
      } catch {
        // Died between probe and fetch — fall through and re-encode rather
        // than fail the download.
      }
    }
    if (hevc === "copyPicture") {
      try {
        return { ...(await transcodeToH264(format!, probed, { keepHevc: true })), title };
      } catch {
        // fall through to the full re-encode below — a slower file beats none
      }
    }

    try {
      return { ...(await transcodeToH264(format!, probed)), title };
    } catch (e) {
      // NEVER fall back to the raw, unvalidated stream here — that's exactly
      // what would silently reintroduce the audio-only bug this check exists
      // to catch. Try yt-dlp's own independent extraction as a second
      // opinion; if that also fails, try the platform's OTHER direct stream
      // (TikTok's TikWM fallback exposes an HD bytevc1/H.265 stream AND a
      // plain H.264 one — when the HD transcode fails and TikTok blocks
      // yt-dlp, the H.264 stream still yields a real, playable video). Only
      // when every validated path fails do we surface an error instead of a
      // "successful" download that's secretly broken.
      try {
        return { ...(await prepareDownload(url, formatId, kind)), title };
      } catch {
        const rescue =
          meta.formats.find(
            (f) => f.kind === "video" && !!f.directUrl && f.directUrl !== format!.directUrl && f.vcodec === "h264",
          ) ??
          meta.formats.find(
            (f) => f.kind === "video" && !!f.directUrl && f.directUrl !== format!.directUrl,
          );
        if (rescue) {
          try {
            // transcodeToH264 probes first: genuine H.264 is remuxed (fast),
            // anything else is re-encoded — never proxied unvalidated.
            return { ...(await transcodeToH264(rescue)), title };
          } catch {
            /* fall through to the original error */
          }
        }
        throw e instanceof YtDlpError ? e : new YtDlpError("could not produce a playable video", "DOWNLOAD_FAILED");
      }
    }
  }

  if (hasDirect) {
    try {
      return { ...(await proxyDownload(format!)), title };
    } catch {
      // Direct URL expired/blocked — fall through to yt-dlp.
    }
  }

  // yt-dlp pipeline (no direct URL, or the direct proxy above failed).
  // produceTo guarantees H.264.
  try {
    return { ...(await prepareDownload(url, formatId, kind)), title };
  } catch (err) {
    if (hasDirect) {
      try {
        return { ...(await transcodeToH264(format!)), title };
      } catch {
        return { ...(await proxyDownload(format!)), title };
      }
    }

    /*
      🔴 A quality rung that does not exist must not be a dead end (owner,
      2026-08-09: "this Facebook link is showing error 502").

      Reproduced exactly: for that post yt-dlp advertised 2160p, 1440p, 1080p
      and 720p; 2160p returned 502 while 1080p and 720p returned the same file,
      byte for byte. yt-dlp lists what the platform's manifest CLAIMS, and
      Facebook's manifest claims renditions it will not serve — so the top of
      the list, which is what anyone picks, was the one guaranteed to fail.

      We cannot know which rungs are real without trying them, so the honest
      behaviour is to try another rather than hand back an error for a video
      that is plainly downloadable. One retry, at the platform's own best
      available format: the visitor gets the file, at a resolution that exists,
      instead of a 502 for one that never did.
    */
    if (kind === "video" && formatId !== "best") {
      try {
        return { ...(await prepareDownload(url, "best", kind)), title };
      } catch {
        /* the whole video is genuinely unavailable — report the real error */
      }
    }
    throw err;
  }
}
