/**
 * Sticker artwork address as the browser should load it (2026-12-11). The twelve stock stickers were stored as
 * `https://frenzsave.com/stickers/<slug>.svg` (0300); since www became the main address the bare domain only answers
 * with a 308, and phones drew every sticker as a broken image. Our own `/stickers/…` artwork is served from the page's
 * own origin instead (no redirect, any of our hosts). Uploaded artwork elsewhere is left exactly as stored.
 */
const OWN_STICKER = /^https:\/\/(?:www\.)?frenzsave\.com(\/stickers\/[A-Za-z0-9._-]+)$/;

export function stickerArtUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string" || !url) return null;
  const m = OWN_STICKER.exec(url);
  return m ? m[1]! : url;
}
