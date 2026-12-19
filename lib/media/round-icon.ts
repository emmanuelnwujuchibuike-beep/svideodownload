import "server-only";

/** 30 pt at @3x: the size iOS draws a tab bar picture. */
export const ICON_SIZE = 90;

/** The circle the picture is cut to: a white disc used as a mask (dest-in keeps the photo only inside it). */
const CIRCLE_MASK = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${ICON_SIZE}" height="${ICON_SIZE}"><circle cx="${ICON_SIZE / 2}" cy="${ICON_SIZE / 2}" r="${ICON_SIZE / 2}" fill="#fff"/></svg>`);

/**
 * Any photo (WebP, JPEG, PNG, AVIF, GIF) → an ICON_SIZE square PNG, filled edge to edge and cut to a circle with clear
 * corners — the app's "Me" tab picture (app/api/v1/app/avatar-icon). sharp, imported on use like lib/media/thumbnail.ts.
 */
export async function roundIcon(bytes: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  return sharp(bytes, { failOn: "none" })
    .rotate()
    .resize(ICON_SIZE, ICON_SIZE, { fit: "cover", position: "attention" })
    .ensureAlpha()
    .composite([{ input: CIRCLE_MASK, blend: "dest-in" }])
    .png()
    .toBuffer();
}
