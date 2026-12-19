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
