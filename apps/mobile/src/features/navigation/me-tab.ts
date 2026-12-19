/**
 * The "Me" tab's picture (owner, 2026-12-19: "make users profile avatar to show on the Profile button like
 * WhatsApp but when there's no avatar it should show like that"). The system tab bar can't round a picture, so the
 * website cuts the circle (GET /api/v1/app/avatar-icon). `v` changes with the photo, so a new photo is a new
 * address and the year-long cache never shows an old face. No photo (or not signed in) → null: keep the symbol.
 */
export function meTabIconUrl(baseUrl: string, userId: string | null | undefined, avatarUrl: string | null | undefined): string | null {
  if (!userId || !avatarUrl) return null;
  let h = 5381;
  for (let i = 0; i < avatarUrl.length; i++) h = ((h * 33) ^ avatarUrl.charCodeAt(i)) >>> 0;
  return `${baseUrl.replace(/\/+$/, "")}/api/v1/app/avatar-icon?u=${encodeURIComponent(userId)}&v=${h.toString(36)}`;
}

/** The tab bar's icon box in points (an SF Symbol tab icon is about this size). */
export const ME_TAB_ICON_POINTS = 28;
/** The server cuts a 90 px circle (lib/media/round-icon.ts ICON_SIZE): drawn at 3x, it fills the box sharply. */
export const ME_TAB_ICON_SCALE = 3;

/**
 * The image source for the tab. Owner 2026-12-19 (screenshot): the photo covered the whole "Me" button — the system
 * tab bar draws a picture at its pixel size IN POINTS, so the 90 px circle came out 90 pt wide. Giving the size and
 * scale makes the loader (react-native-screens RNSImageLoadingHelper → RCTImageLoader size/scale) hand the bar a
 * 28 pt image at 3x, the size of the other tab icons.
 */
export function meTabIconSource(uri: string): { uri: string; width: number; height: number; scale: number } {
  return { uri, width: ME_TAB_ICON_POINTS, height: ME_TAB_ICON_POINTS, scale: ME_TAB_ICON_SCALE };
}
