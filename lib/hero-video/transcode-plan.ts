/**
 * The hero-video conversion the WORKER runs (owner, 2026-12-04, uploading from an iPhone: "Am getting this error when I
 * try to upload" — Photos hands Safari a MOV, usually HEVC, which Chrome and most Android phones cannot play).
 *
 * One web delivery copy, quality kept (owner: "do not unnecessarily reduce the source video's quality … do not upscale"):
 *   · H.264 High + AAC in MP4, the index up front (+faststart): every browser plays it and it starts at once;
 *   · the short edge brought down to 1080 px only when it is larger (a 4K phone video becomes 1080p), never upscaled; the
 *     ratio kept exactly, the other edge rounded to even; the phone's rotation applied first, so portrait stays portrait;
 *   · at most 30 frames a second (a 60 fps phone video becomes 30; 24/25/30 stay as they are) — half the bytes for a
 *     background picture nobody watches frame by frame;
 *   · CRF 21 with a 6 Mbps ceiling: visually the source on a phone, ~10–20 MB for 30 s.
 * The argument list is built from constants and two paths this module is given — nothing from the upload (its name,
 * its codecs) ever reaches ffmpeg as an argument.
 */

export const HERO_OUT_SHORT_EDGE = 1080;
export const HERO_OUT_MAX_FPS = 30;

/**
 * Even-sized, ratio-kept, never upscaled: the short edge becomes min(1080, itself). The picture is written in the
 * STANDARD video range with the BT.709 matrix (a phone's full-range "yuvj" picture otherwise came out flat — measured on
 * the owner's clip, 2026-12-04), and the output is TAGGED BT.709 below: an untagged video under 720p is decoded with the
 * old SD matrix by most players, which shifts and dulls the colours.
 */
export const HERO_SCALE_FILTER = `scale=w='if(gt(iw,ih),-2,min(${HERO_OUT_SHORT_EDGE},iw))':h='if(gt(iw,ih),min(${HERO_OUT_SHORT_EDGE},ih),-2)':out_range=tv:out_color_matrix=bt709`;

/**
 * An HDR source (an iPhone records HLG / BT.2020 by default; some phones PQ): tone-mapped to SDR BT.709 first — an HDR
 * picture squeezed into 8-bit H.264 without it is grey and washed out on every screen. zimg (`zscale`) does the
 * conversion in linear light. `mobius` at 0.7 leaves everything up to 70 % of white as it is and rolls only brighter
 * highlights (sky, lamps) into range — measured 2026-12-04 on an HLG clip against its SDR original: average brightness
 * 122 vs 126, peak 206 vs 209. The usual `hable` came out far too dark (86, peak 148); a plain clip blows highlights out.
 */
export const HERO_HDR_FILTER = `zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:param=0.7:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,${HERO_SCALE_FILTER}`;

/** The source's colour transfer (ffprobe `color_transfer`) that means HDR. */
export function isHdrTransfer(transfer: string | null | undefined): boolean {
  return transfer === "arib-std-b67" || transfer === "smpte2084";
}

export function buildHeroTranscodeArgs(input: string, output: string, opts: { hdr?: boolean } = {}): string[] {
  return [
    "-hide_banner", "-loglevel", "error", "-y",
    "-i", input,
    "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", opts.hdr ? HERO_HDR_FILTER : HERO_SCALE_FILTER,
    "-fpsmax", String(HERO_OUT_MAX_FPS),
    "-c:v", "libx264", "-profile:v", "high", "-preset", "veryfast", "-crf", "21",
    "-maxrate", "6M", "-bufsize", "12M", "-pix_fmt", "yuv420p",
    // what the picture IS, written into the file so every player decodes it the same
    "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
    "-c:a", "aac", "-b:a", "128k", "-ac", "2",
    "-map_metadata", "-1",
    "-movflags", "+faststart",
    output,
  ];
}

/** Poster: one frame at 1 s (0.1 s for a very short clip) of the RESULT, a light JPEG. */
export function buildHeroPosterArgs(video: string, output: string, durationSeconds: number | null): string[] {
  const at = durationSeconds !== null && durationSeconds < 2 ? "0.1" : "1";
  return ["-hide_banner", "-loglevel", "error", "-y", "-ss", at, "-i", video, "-frames:v", "1", "-vf", "scale='min(1280,iw)':-2", "-q:v", "4", "-map_metadata", "-1", output];
}

/**
 * Which video codec a picked file carries, read from its own bytes (the sample entry four-cc in the MP4/MOV index):
 * "h264" plays everywhere and uploads as it is; "hevc" (and anything unknown in a MOV) goes to the worker. WebM has no
 * such box and is treated as playable. `chunks` are the file's first and last few MB — the index sits at one end.
 */
export function sniffCodec(chunks: Uint8Array[]): "h264" | "hevc" | "unknown" {
  let h264 = false;
  for (const b of chunks) {
    for (let i = 0; i + 4 <= b.length; i++) {
      // 'h' 'v' 'c' '1' / 'h' 'e' 'v' '1' — HEVC sample entries
      if (b[i] === 0x68 && ((b[i + 1] === 0x76 && b[i + 2] === 0x63) || (b[i + 1] === 0x65 && b[i + 2] === 0x76)) && b[i + 3] === 0x31) return "hevc";
      // 'a' 'v' 'c' '1' / 'a' 'v' 'c' '3' — H.264
      if (b[i] === 0x61 && b[i + 1] === 0x76 && b[i + 2] === 0x63 && (b[i + 3] === 0x31 || b[i + 3] === 0x33)) h264 = true;
    }
  }
  return h264 ? "h264" : "unknown";
}
