/**
 * Sticker artwork address as the browser should load it (2026-12-11). The twelve stock stickers were stored as
 * `https://frenzsave.com/stickers/<slug>.svg` (0300); since www became the main address the bare domain only answers
 * with a 308, and phones drew every sticker as a broken image. Our own `/stickers/…` artwork is served from the page's
 * own origin instead (no redirect, any of our hosts). Uploaded artwork elsewhere is left exactly as stored.
 */
const OWN_STICKER = /^https:\/\/(?:www\.)?frenzsave\.com(\/stickers\/(?:3d\/)?[A-Za-z0-9._-]+)$/;

/** The twelve stock stickers that have Blender 3D artwork (public/stickers/3d, 0348). */
const STOCK_3D = new Set(["heart", "rose", "flame", "star", "cake", "coffee", "moon", "planet", "rocket", "diamond", "gift", "crown"]);

export function stickerArtUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string" || !url) return null;
  const m = OWN_STICKER.exec(url) ?? /^(\/stickers\/[A-Za-z0-9._-]+)$/.exec(url);
  if (!m) return url;
  // a gift sent before the 3D artwork carries the stock flat SVG in its snapshot: it shows the 3D sticker too (owner
  // 2026-12-11: "the 3d stickers is what will show every where")
  const flat = /^\/stickers\/([a-z]+)\.svg$/.exec(m[1]!);
  return flat && STOCK_3D.has(flat[1]!) ? `/stickers/3d/${flat[1]}.webp` : m[1]!;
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

/**
 * The picture a sticker shows wherever it sits in a list — chat, comments, the gift box (owner 2026-12-11: the 3D stickers
 * everywhere, one turning at a time): the STILL, whose turn the page's scheduler plays. Never the looping animation, which
 * would keep every gift in a thread moving at once. The animation alone only when there is no still.
 */
export function stickerStillUrl(s: { imageUrl?: string | null; animationUrl?: string | null } | null | undefined): string | null {
  return stickerArtUrl(s?.imageUrl ?? s?.animationUrl ?? null);
}
