/**
 * Sticker artwork address as the browser should load it (2026-12-11). The twelve stock stickers were stored as
 * `https://frenzsave.com/stickers/<slug>.svg` (0300); since www became the main address the bare domain only answers
 * with a 308, and phones drew every sticker as a broken image. Our own `/stickers/…` artwork is served from the page's
 * own origin instead (no redirect, any of our hosts). Uploaded artwork elsewhere is left exactly as stored.
 */
const OWN_STICKER = /^https:\/\/(?:www\.)?frenzsave\.com(\/stickers\/(?:3d\/)?[A-Za-z0-9._-]+)$/;

export function stickerArtUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string" || !url) return null;
  const m = OWN_STICKER.exec(url);
  return m ? m[1]! : url;
}

/**
 * The turntable strip of a Blender-rendered sticker (2026-12-11): `/stickers/3d/<slug>.webp` (the still, frame 1) has
 * `/stickers/3d/<slug>-turn.webp` beside it — STICKER_TURN_FRAMES frames in one row. Null for any other artwork.
 */
export const STICKER_TURN_FRAMES = 48;
const OWN_3D = /^(?:https:\/\/(?:www\.)?frenzsave\.com)?\/stickers\/3d\/([a-z0-9-]+)\.webp$/;

export function stickerTurnSprite(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  const m = OWN_3D.exec(url);
  // the strip and the looping animation are not stills: they have no strip of their own
  return m && !/-(?:turn|loop)$/.test(m[1]!) ? `/stickers/3d/${m[1]}-turn.webp` : null;
}
