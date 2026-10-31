/**
 * Adaptive-bitrate playback helpers. Cloudflare Stream serves HLS (an auto quality
 * ladder + AV1/H.265/H.264, delivered from the global edge). Safari/iOS play the
 * `.m3u8` manifest natively; everywhere else we attach hls.js — dynamically imported
 * so its ~100 KB never touches a bundle until a Stream video actually plays on a
 * non-native browser.
 *
 * Tuned for a scrolling reels feed: small forward buffer + trimmed back-buffer
 * (low memory/battery), cap the level to the element size (never fetch 4K into a
 * phone-sized player), auto start level by bandwidth (fast first frame), and parse
 * segments in a worker (keeps the main thread — and the device — cool). Any fatal
 * error calls `onFatal` so the caller can fall back to the plain MP4.
 */

/** Does this browser play HLS from a plain `<video src>` (Safari, iOS)? */
export function supportsNativeHls(video: HTMLVideoElement): boolean {
  return (
    video.canPlayType("application/vnd.apple.mpegurl") !== "" ||
    video.canPlayType("application/x-mpegURL") !== ""
  );
}

export interface AttachHlsOptions {
  /** Fired on an unrecoverable error so the caller can fall back to MP4. */
  onFatal?: () => void;
  /** Fired once the first frames are parsed — for time-to-first-frame metrics. */
  onReady?: () => void;
  /**
   * Never auto-select a level taller than this (px). Spec: "do not default to
   * the highest resolution" — a weak connection, data-saver, or low battery
   * should cap the ladder instead of quietly buffering 4K. `null`/omitted = no
   * extra cap beyond `capLevelToPlayerSize`.
   */
  maxHeight?: number | null;
  /**
   * Buffer geometry from the FrenzStream governor (Feature 15 Part 2).
   *
   * 🔴 These were HARDCODED here, and that was the bug the governor exists to
   * fix: a data-saver viewer got a 480p cap (correct) alongside a 12-second
   * forward buffer and a 6-second back buffer (not correct) — the cap saved data
   * and the buffers spent it again. Quality and buffering are one decision and
   * they are made together now. Omitted values keep the previous constants, so
   * a caller that has not been migrated behaves exactly as before.
   */
  buffer?: {
    forwardSec?: number;
    maxForwardSec?: number;
    backSec?: number;
    /** hls.js's first-guess bandwidth, before it has measured anything. */
    startBitrateEstimate?: number;
  };
}

export interface HlsHandle {
  /** Fully releases the decoder + buffers (important for a long reels session). */
  destroy: () => void;
  /** Re-apply a quality cap after attach (e.g. once a battery reading resolves). */
  setMaxHeightCap: (maxHeight: number | null) => void;
  /** Last-observed rendition bitrate (kbps), for observability. */
  getBitrateKbps: () => number | undefined;
}

type HlsInstance = InstanceType<typeof import("hls.js").default>;

/** The first bandwidth guess before anything is measured — a good mobile connection, not a pessimistic 1 Mbps. */
const GOOD_CONNECTION_ESTIMATE_BPS = 8_000_000;

/**
 * Picks the level index for a height cap by actual height, not array position —
 * hls.js doesn't guarantee `levels` is sorted ascending by height (it sorts by
 * bitrate, and a rendition ladder can have same-height/different-bitrate pairs),
 * so scanning "last index that qualifies" can pick the wrong rung.
 */
function applyHeightCap(hls: HlsInstance, maxHeight: number | null | undefined) {
  if (!maxHeight) {
    hls.autoLevelCapping = -1; // no extra cap — capLevelToPlayerSize still applies
    return;
  }
  const levels = hls.levels ?? [];
  let bestIndex = -1;
  let bestHeight = -1;
  let lowestIndex = -1;
  let lowestHeight = Infinity;
  levels.forEach((lvl, i) => {
    const h = lvl.height || 0;
    if (!h) return;
    if (h < lowestHeight) {
      lowestHeight = h;
      lowestIndex = i;
    }
    if (h <= maxHeight && h > bestHeight) {
      bestHeight = h;
      bestIndex = i;
    }
  });
  // Nothing at/under the cap (e.g. ladder starts above it) — keep the lowest rung
  // rather than forcing an unbounded auto level.
  hls.autoLevelCapping = bestIndex !== -1 ? bestIndex : lowestIndex;
}

/**
 * Attach an HLS stream to a `<video>` via hls.js. Returns a handle to destroy
 * (release decoder + buffers) or refine the quality cap later.
 */
export async function attachHls(
  video: HTMLVideoElement,
  url: string,
  opts: AttachHlsOptions = {},
): Promise<HlsHandle> {
  const noop: HlsHandle = { destroy: () => {}, setMaxHeightCap: () => {}, getBitrateKbps: () => undefined };
  let mod;
  try {
    mod = (await import("hls.js")).default;
  } catch {
    opts.onFatal?.();
    return noop;
  }
  const Hls = mod;
  if (!Hls.isSupported()) {
    opts.onFatal?.();
    return noop;
  }

  const hls = new Hls({
    // Buffer geometry comes from the governor when the caller supplies one; the
    // fallbacks are the constants this used to hardcode, so an unmigrated caller
    // is byte-for-byte unchanged.
    maxBufferLength: opts.buffer?.forwardSec ?? 12, // seconds buffered ahead
    maxMaxBufferLength: opts.buffer?.maxForwardSec ?? 24,
    backBufferLength: opts.buffer?.backSec ?? 6, // drop already-watched buffer → stable memory on long scroll
    /*
      🔴 NOT CAPPED TO THE PLAYER, NOT STARTED LOW (owner 2026-10-31: "play through streaming but not reduce the quality
      when they watch it"). A feed card is a small element, and capping to its size served a phone a rung well below
      the clip's own; a 1 Mbps first guess started every clip on a low rung and climbed in view. The top rendition is
      chosen at MANIFEST_PARSED below (within the governor's ceiling — Data Saver, a slow radio, a struggling decoder),
      and the estimate starts high. ABR still steps down on a connection that genuinely can't carry it.
    */
    capLevelToPlayerSize: false,
    startLevel: -1,
    abrEwmaDefaultEstimate: Math.max(opts.buffer?.startBitrateEstimate ?? 0, GOOD_CONNECTION_ESTIMATE_BPS),
    enableWorker: true, // parse segments off the main thread (CPU/thermal)
    lowLatencyMode: false,
    // Fail fast so a not-yet-ready Stream video falls back to MP4 quickly.
    manifestLoadingMaxRetry: 1,
    manifestLoadingTimeOut: 8_000,
    fragLoadingMaxRetry: 2,
  });

  let recovered = false;
  hls.on(Hls.Events.ERROR, (_evt: unknown, data: { fatal?: boolean; type?: string }) => {
    if (!data.fatal) return;
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
      recovered = true;
      try {
        hls.recoverMediaError();
        return;
      } catch {
        /* fall through to fatal */
      }
    }
    opts.onFatal?.();
  });
  if (opts.onReady) hls.once(Hls.Events.FRAG_BUFFERED, () => opts.onReady?.());
  // Never default to the top of the ladder on a weak connection / data-saver /
  // low battery — apply the caller's cap as soon as levels are known. Tracked in
  // a mutable var (not the closed-over `opts.maxHeight`) so a `setMaxHeightCap`
  // call that lands BEFORE the manifest parses (the battery read can resolve
  // faster than the manifest's network round-trip) isn't clobbered when this
  // handler fires afterward with the stale initial value.
  let desiredMaxHeight = opts.maxHeight;
  hls.once(Hls.Events.MANIFEST_PARSED, () => {
    applyHeightCap(hls, desiredMaxHeight);
    // start on the top rung the ceiling allows (autoLevelCapping is -1 when nothing caps it)
    const cap = hls.autoLevelCapping;
    const top = cap >= 0 ? cap : (hls.levels?.length ?? 0) - 1;
    if (top >= 0) hls.startLevel = top;
  });

  hls.loadSource(url);
  hls.attachMedia(video);

  return {
    destroy: () => {
      try {
        hls.destroy();
      } catch {
        /* already gone */
      }
    },
    setMaxHeightCap: (maxHeight) => {
      desiredMaxHeight = maxHeight;
      applyHeightCap(hls, maxHeight); // no-op if levels aren't parsed yet; desiredMaxHeight still wins later
    },
    getBitrateKbps: () => {
      const level = hls.levels?.[hls.currentLevel];
      return level?.bitrate ? Math.round(level.bitrate / 1000) : undefined;
    },
  };
}
