import "server-only";

import { parseOg, type OgData } from "@/lib/more-from-studio/links-model";
import { sourceUrlProblem } from "@/lib/source-url";

/**
 * A website's own preview (og:image, title, description) for a website-only Apps Studio ad (0337, owner 2026-12-03:
 * "user should be able to advertise only website without image or video only on Studio page").
 *
 * Read ONCE, when the advertiser adds the link — never when a visitor opens the Studio. Only the top of the page is read
 * (the og: tags live in <head>; a shop's home page can run past a megabyte — see app/api/ads/og/route.ts). Every address,
 * the page's and the image's, and where their redirects land, must be public (`sourceUrlProblem`), so this cannot be
 * used to make the server fetch a private address.
 */

const HEAD_BYTES = 400_000;
const IMAGE_MAX = 3_000_000;
const UA = "Mozilla/5.0 (compatible; FrenzsaveLinkPreview/1.0)";
export const SITE_IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" };

export async function readSitePreview(url: string): Promise<(OgData & { finalUrl: string }) | null> {
  if (sourceUrlProblem(url)) return null;
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(8_000) });
    const finalUrl = res.url || url;
    if (!res.ok || !res.body || sourceUrlProblem(finalUrl)) return null;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    while (html.length < HEAD_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    await reader.cancel().catch(() => {});
    return { ...parseOg(html, finalUrl), finalUrl };
  } catch {
    return null;
  }
}

/** The preview image's bytes, when it is a public image of a type we serve and at most 3 MB; else null. */
export async function readSiteImage(imageUrl: string): Promise<{ bytes: Uint8Array; type: string; ext: string } | null> {
  if (!imageUrl || sourceUrlProblem(imageUrl)) return null;
  try {
    const res = await fetch(imageUrl, { headers: { "User-Agent": UA }, redirect: "follow", signal: AbortSignal.timeout(10_000) });
    if (!res.ok || !res.body || sourceUrlProblem(res.url || imageUrl)) return null;
    const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    const ext = SITE_IMAGE_TYPES[type];
    if (!ext) return null;
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > IMAGE_MAX) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const p of parts) {
      bytes.set(p, at);
      at += p.byteLength;
    }
    return total > 0 ? { bytes, type, ext } : null;
  } catch {
    return null;
  }
}
