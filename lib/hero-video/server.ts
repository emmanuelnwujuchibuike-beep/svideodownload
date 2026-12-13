import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { makeSizedWebp } from "@/lib/media/thumbnail";
import { sourceUrlProblem } from "@/lib/source-url";

import { embedOnlyProblem, HERO_VIDEO_DEFAULTS, heroKeyFor, normalizeHeroVideos, type HeroTarget, type HeroVideoSettings, type HeroVideoSlide } from "./model";

export * from "./model";

/**
 * The hero videos as the pages read them (lib/hero-video/model.ts says what they are).
 *
 * Read when a static page is generated — the landing and /downloads are force-static, /ai is ISR — never per visitor, so
 * a visitor costs no database read. Freshness is an EVENT, not a clock: the admin save calls revalidatePath("/",
 * "layout") (app/api/admin/hero-videos/route.ts), the same call the landing settings route makes. A short in-memory
 * cache only spares the many pages of one build from asking again. Fails open to the code defaults; a failure is never
 * cached, and is retried (a failed read at build time would bake a page without the videos for a day — the Studio links
 * lesson, lib/more-from-studio/links.ts).
 */

const hasSupabase = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

const cache = new Map<HeroTarget, { at: number; value: HeroVideoSettings; own: boolean }>();

/**
 * The stored row merged over nothing: a saved row replaces the code defaults whole. `target`: the landing + /downloads
 * hero (default) or the Frenz AI page's (owner 2026-12-13) — the AI page shows the landing's until its own is saved.
 */
export async function getHeroVideos(target: HeroTarget = "landing"): Promise<HeroVideoSettings> {
  return (await readHero(target)).value;
}

/** Whether the target has its OWN saved hero (the AI page, before its first save, borrows the landing's). */
export async function heroHasOwnRow(target: HeroTarget): Promise<boolean> {
  return (await readHero(target)).own;
}

async function readHero(target: HeroTarget): Promise<{ value: HeroVideoSettings; own: boolean }> {
  const hit = cache.get(target);
  if (hit && Date.now() - hit.at < 60_000) return hit;
  if (!hasSupabase) return { value: HERO_VIDEO_DEFAULTS, own: false };
  const WAITS = [400, 1200];
  for (let attempt = 0; attempt <= WAITS.length; attempt++) {
    try {
      const { data, error } = await createAdminClient().from("settings").select("value").eq("key", heroKeyFor(target)).maybeSingle();
      if (error) throw error;
      if (!data?.value && target === "ai") {
        const borrowed = await readHero("landing");
        const entry = { at: Date.now(), value: borrowed.value, own: false };
        cache.set(target, entry);
        return entry;
      }
      const entry = { at: Date.now(), value: data?.value ? normalizeHeroVideos(data.value) : HERO_VIDEO_DEFAULTS, own: !!data?.value };
      cache.set(target, entry);
      return entry;
    } catch {
      const wait = WAITS[attempt];
      if (wait !== undefined) await new Promise((r) => setTimeout(r, wait));
    }
  }
  console.warn("[hero-videos] read failed after retries — rendering with the code defaults", { target });
  return { value: HERO_VIDEO_DEFAULTS, own: false };
}

export async function setHeroVideos(next: HeroVideoSettings, target: HeroTarget = "landing"): Promise<HeroVideoSettings> {
  const value = normalizeHeroVideos(next);
  const { error } = await createAdminClient().from("settings").upsert({ key: heroKeyFor(target), value }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  cache.clear();
  return value;
}

const UA = "Mozilla/5.0 (compatible; FrenzsaveMediaCheck/1.0)";

/**
 * Prove a link is a media file a browser can play, before it reaches every visitor (owner: "Verify that each URL actually
 * returns a playable video. Do not assume that an ordinary webpage URL or social-media sharing URL is a direct video").
 *
 * Asks for the first 4 kB only (a Range request — never the whole file) and checks: the answer is 200/206; the type is a
 * video (or an image, for a poster) — confirmed from the file's own first bytes when the server says only
 * "octet-stream"; and, for a video, that the server honours byte ranges, without which an iPhone refuses to play it.
 * The codec cannot be read here; the admin editor measures the picture in the browser before saving.
 */
export async function probeMedia(url: string, kind: "video" | "poster"): Promise<{ ok: true } | { ok: false; error: string }> {
  const what = kind === "video" ? "video" : "poster";
  const ssrf = sourceUrlProblem(url);
  if (ssrf) return { ok: false, error: `The ${what} link: ${ssrf}` };
  const page = embedOnlyProblem(url);
  if (page) return { ok: false, error: page };
  let res: Response;
  try {
    res = await fetch(url, { headers: { "User-Agent": UA, Range: "bytes=0-4095" }, redirect: "follow", signal: AbortSignal.timeout(12_000) });
  } catch {
    return { ok: false, error: `The ${what} link didn't answer. Check it opens in a browser.` };
  }
  try {
    if (res.url && sourceUrlProblem(res.url)) return { ok: false, error: `The ${what} link redirects somewhere we can't use.` };
    if (res.status !== 200 && res.status !== 206) return { ok: false, error: `The ${what} link answered ${res.status}.` };
    const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    const head = new Uint8Array(await readUpTo(res, 64));
    if (kind === "poster") {
      if (type.startsWith("image/") || sniffImage(head)) return { ok: true };
      return { ok: false, error: type.startsWith("text/html") ? "The poster link is a web page, not an image file." : `The poster link is "${type || "unknown"}", not an image.` };
    }
    if (type.startsWith("text/html")) return { ok: false, error: "The video link is a web page, not a video file. Use a direct .mp4 / .webm link or upload the video." };
    if (type === "video/quicktime") return { ok: false, error: "That's a MOV video, which only plays in Safari. Use an MP4 (H.264) copy." };
    const sniffed = sniffVideo(head);
    if (!(type === "video/mp4" || type === "video/webm" || sniffed)) return { ok: false, error: `The video link is "${type || "unknown"}", not an MP4 or WebM video.` };
    if (sniffed === "mov") return { ok: false, error: "That file is a QuickTime MOV, which only plays in Safari. Use an MP4 (H.264) copy." };
    if (res.status !== 206) return { ok: false, error: "The video's host doesn't support byte-range requests, so iPhones won't play it. Upload the video here instead." };
    return { ok: true };
  } finally {
    await res.body?.cancel().catch(() => undefined);
  }
}

async function readUpTo(res: Response, n: number): Promise<ArrayBuffer> {
  const reader = res.body?.getReader();
  if (!reader) return new ArrayBuffer(0);
  const out = new Uint8Array(n);
  let at = 0;
  while (at < n) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    const take = Math.min(value.byteLength, n - at);
    out.set(value.subarray(0, take), at);
    at += take;
  }
  return out.buffer.slice(0, at);
}

/** "mp4" / "webm" / "mov" from a file's first bytes, or null. */
export function sniffVideo(b: Uint8Array): "mp4" | "webm" | "mov" | null {
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  if (b.length >= 12 && String.fromCharCode(b[4]!, b[5]!, b[6]!, b[7]!) === "ftyp") {
    const brand = String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!);
    return brand === "qt  " ? "mov" : "mp4";
  }
  return null;
}

function sniffImage(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  const jpeg = b[0] === 0xff && b[1] === 0xd8;
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const webp = String.fromCharCode(b[0]!, b[1]!, b[2]!, b[3]!) === "RIFF" && String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!) === "WEBP";
  const avif = String.fromCharCode(b[4]!, b[5]!, b[6]!, b[7]!) === "ftyp" && /avi[fs]/.test(String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!));
  return jpeg || png || webp || avif;
}

/*
  🔴 A PICTURE THE INSTANT THE PAGE ARRIVES (owner, 2026-12-04: "the purple background still shows after landing before the
  video, instead the video cover"). The poster is its own file (~50 kB from storage) and the shade's violet showed until it
  came. A 24 px wide copy of it — a few hundred bytes as a data URL — is written into the HTML (hero-video-show.tsx) and
  stretched to fill the hero, naturally soft; the real poster sharpens in over it, then the video plays. Made when the
  page is generated (never per visitor) and kept per poster URL; any failure is simply no placeholder.
*/
const placeholders = new Map<string, string>();

async function placeholderOf(poster: string): Promise<string> {
  const known = placeholders.get(poster);
  if (known !== undefined) return known;
  let out = "";
  try {
    if (!sourceUrlProblem(poster)) {
      const res = await fetch(poster, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.byteLength <= 2 * 1024 * 1024) {
          const small = await makeSizedWebp(bytes, { maxWidth: 24, quality: 45 });
          if (small && small.buffer.byteLength <= 2048) out = `data:image/webp;base64,${small.buffer.toString("base64")}`;
        }
      }
    }
  } catch {
    out = "";
  }
  placeholders.set(poster, out);
  return out;
}

/** The slides with Video 1's instant placeholder (`blur`) — the only one shown before its own poster. */
export async function withPlaceholder(slides: HeroVideoSlide[]): Promise<HeroVideoSlide[]> {
  const first = slides[0];
  if (!first?.poster) return slides;
  const blur = await placeholderOf(first.poster);
  return blur ? [{ ...first, blur }, ...slides.slice(1)] : slides;
}
