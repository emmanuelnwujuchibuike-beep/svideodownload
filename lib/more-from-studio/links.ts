import { createAdminClient } from "@/lib/supabase/admin";
import { hasR2, putR2 } from "@/lib/storage/r2";
import { sourceUrlProblem } from "@/lib/source-url";

import {
  DEFAULT_STUDIO_LINKS,
  cleanHttpsUrl,
  STUDIO_LINKS_KEY,
  normalizeStudioLinks,
  parseOg,
  type OgData,
  type StudioLinksSettings,
} from "./links-model";

export * from "./links-model";

/**
 * Server side of "More from Frenz Studio" (lib/more-from-studio/links-model.ts has the why).
 *
 * The read is the service-role client — no cookies — so the static landing stays static, exactly like
 * `getMultiLinkSettings`; it runs when the page is (re)generated, not per visitor. A save calls
 * `revalidatePath("/", "layout")` (the admin route), so a change shows on the next request.
 *
 * The site's page is fetched ONCE, when the admin adds or refreshes a link — never when a visitor opens the modal — and
 * its og:image is copied to our R2 bucket, so the modal shows an image from our own CDN rather than hot-linking the
 * other site on every view.
 */

const hasSupabase = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

let cache: { at: number; value: StudioLinksSettings } | null = null;

export async function getStudioLinks(): Promise<StudioLinksSettings> {
  if (cache && Date.now() - cache.at < 60_000) return cache.value;
  if (!hasSupabase) return DEFAULT_STUDIO_LINKS;
  /*
    One retry before failing open (2026-11-05): /downloads and the landing are STATIC — this runs when the page is built
    or regenerated, and one slow Supabase answer at that moment baked a page with no button for a whole day (it happened
    on the 11-05 deploy: the landing had the button, /downloads did not).
  */
  // up to 4 tries (a build renders hundreds of pages at once, and a failed read bakes a page with no button)
  const WAITS = [400, 1200, 2500];
  for (let attempt = 0; attempt <= WAITS.length; attempt++) {
    try {
      const { data, error } = await createAdminClient().from("settings").select("value").eq("key", STUDIO_LINKS_KEY).maybeSingle();
      if (error) throw error;
      const value = normalizeStudioLinks(data?.value);
      cache = { at: Date.now(), value };
      return value;
    } catch {
      const wait = WAITS[attempt];
      if (wait !== undefined) await new Promise((r) => setTimeout(r, wait));
    }
  }
  // visible in the CI build log: this page was generated without the Studio links
  console.warn("[studio-links] read failed after retries — rendering without the More from Frenz Studio button");
  return DEFAULT_STUDIO_LINKS; // fail open, and don't cache a failure
}

export async function setStudioLinks(next: StudioLinksSettings): Promise<StudioLinksSettings> {
  const value = normalizeStudioLinks(next);
  const { error } = await createAdminClient().from("settings").upsert({ key: STUDIO_LINKS_KEY, value }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  cache = null;
  return value;
}

const UA = "Mozilla/5.0 (compatible; FrenzsaveLinkPreview/1.0)";
const HTML_MAX = 1_000_000;
const IMAGE_MAX = 3_000_000;
const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif", "image/gif": "gif" };

async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const reader = res.body?.getReader();
  if (!reader) return null;
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

/**
 * Fetch a page and read its Open Graph tags. Throws a readable message the admin sees. `finalUrl` is where the site
 * actually landed after redirects (converteasy.app → www.converteasy.app): the link is stored there, so a visitor's tap
 * skips the redirect hop and lands on the page that was prefetched.
 */
export async function fetchOg(url: string): Promise<OgData & { finalUrl: string }> {
  const problem = sourceUrlProblem(url);
  if (problem) throw new Error(problem);
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`The site answered ${res.status}.`);
  const bytes = await readCapped(res, HTML_MAX);
  if (!bytes) throw new Error("The page is too large to read.");
  const finalUrl = cleanHttpsUrl(res.url) ?? url;
  return { ...parseOg(new TextDecoder().decode(bytes), finalUrl), finalUrl };
}

/** Copy an og:image to our R2 bucket; returns the R2 URL, or the original URL when R2 is off or the copy fails. */
export async function rehostImage(imageUrl: string, id: string): Promise<string> {
  if (!imageUrl || !hasR2 || sourceUrlProblem(imageUrl)) return imageUrl;
  try {
    const res = await fetch(imageUrl, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10_000) });
    const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    const ext = IMAGE_TYPES[type];
    if (!res.ok || !ext) return imageUrl;
    const bytes = await readCapped(res, IMAGE_MAX);
    if (!bytes) return imageUrl;
    return await putR2(`studio/${id}-${Date.now().toString(36)}.${ext}`, bytes, type);
  } catch {
    return imageUrl;
  }
}
