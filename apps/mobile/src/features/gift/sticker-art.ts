/**
 * Sticker artwork for the app, after the website's lib/gift/sticker-url.ts (owner 2026-12-18: "Gifts are not showing
 * the animation"). The app drew the stored address as-is, so a gift sent before the 3D art carried
 * `https://frenzsave.com/stickers/heart.svg`: an SVG React Native can't draw, on the bare domain that only answers with
 * a redirect. Here:
 *  - our own `/stickers/…` art is loaded from the app's site (www), never the bare domain;
 *  - a stock flat SVG shows its 3D still (`/stickers/3d/<slug>.webp`), like the website;
 *  - a 3D still has its turntable strip beside it (`<slug>-turn.webp`, TURN_FRAMES frames in one row), which
 *    Sticker.tsx plays. Uploaded artwork elsewhere is left exactly as stored.
 */
export const TURN_FRAMES = 48;

const STOCK_3D = new Set(["heart", "rose", "flame", "star", "cake", "coffee", "moon", "planet", "rocket", "diamond", "gift", "crown"]);
const OWN = /^(?:https:\/\/(?:www\.)?frenzsave\.com)?(\/stickers\/(?:3d\/)?[A-Za-z0-9._-]+)$/;
const OWN_3D_STILL = /^\/stickers\/3d\/([a-z0-9-]+)\.webp$/;

const trim = (base: string) => base.replace(/\/+$/, "");

/**
 * The stock sticker a stored address names (its flat SVG, 3D still or turntable), or null for anything else.
 *
 * Owner 2026-12-19: "the sticker gallery takes time to open. Use a more light iOS 3D sticker quality and not the one
 * with blender." Each Blender sticker also loaded a 7680 × 160 turntable strip (100–200 KB, ~5 MB once decoded), twelve
 * of them per sheet. The app now draws the stock stickers from art bundled with it (assets/stickers: Fluent 3D, MIT),
 * so the gallery shows at once with nothing downloaded; an uploaded sticker still loads from its address.
 */
export function stockSlug(url: string | null | undefined): string | null {
  if (typeof url !== "string" || !url) return null;
  const m = OWN.exec(url);
  if (!m) return null;
  const s = /^\/stickers\/(?:3d\/)?([a-z]+)(?:-(?:turn|loop))?\.(?:svg|webp)$/.exec(m[1]!);
  return s && STOCK_3D.has(s[1]!) ? s[1]! : null;
}

export const STOCK_SLUGS: readonly string[] = [...STOCK_3D];

/** The address to load a sticker's still from; null when there is none or it's not a web address. */
export function stickerStill(url: string | null | undefined, base: string): string | null {
  if (typeof url !== "string" || !url) return null;
  const m = OWN.exec(url);
  if (!m) return /^https:\/\//.test(url) ? url : null;
  const path = m[1]!;
  const flat = /^\/stickers\/([a-z]+)\.svg$/.exec(path);
  if (flat) return STOCK_3D.has(flat[1]!) ? `${trim(base)}/stickers/3d/${flat[1]}.webp` : null; // no SVG in the app
  return `${trim(base)}${path}`;
}

/** The turntable strip beside a 3D still; null for anything else (an upload keeps a 3D card turn). */
export function stickerStrip(url: string | null | undefined, base: string): string | null {
  const still = stickerStill(url, base);
  if (!still) return null;
  const path = still.startsWith(trim(base)) ? still.slice(trim(base).length) : null;
  const m = path ? OWN_3D_STILL.exec(path) : null;
  return m && !/-(?:turn|loop)$/.test(m[1]!) ? `${trim(base)}/stickers/3d/${m[1]}-turn.webp` : null;
}

/**
 * A stepped animation for the strip: frame i holds for its whole slot, then jumps (the website's CSS `steps()`), so
 * the native driver can play it. Returns an interpolation for a value running 0 → TURN_FRAMES.
 */
export function stripSteps(size: number, frames = TURN_FRAMES): { inputRange: number[]; outputRange: number[] } {
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  for (let i = 0; i < frames; i++) {
    inputRange.push(i, i + 0.999);
    outputRange.push(-i * size, -i * size);
  }
  inputRange.push(frames);
  outputRange.push(0); // the last step lands back on the still
  return { inputRange, outputRange };
}
