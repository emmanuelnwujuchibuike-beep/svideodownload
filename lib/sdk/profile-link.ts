/**
 * The public link to a profile, for the apps' Share buttons (owner, 2026-12-19: "The app share profile link shows
 * /u/username/ while I removed the u long ago on the website"). Same rule as the website's profilePath
 * (lib/social/profile-url.ts): `https://www.frenzsave.com/<handle>`. A handle outside the member format, or one of the
 * names only an admin account may hold, keeps `/u/<handle>` (it can't live at the top level). Old /u/ links still work:
 * the website redirects them. Dependency-free (part of @frenzsave/sdk); profile-link.test.ts pins it to profilePath.
 */
const HANDLE = /^[a-z0-9_]{3,20}$/;
/** reserved names a member can never hold but an admin account may (lib/social/profile-url.ts ADMIN_ONLY_HANDLES) */
const ADMIN_ONLY = new Set(["frenzsave"]);

export function profileLinkPath(handle: string | null | undefined): string {
  const h = String(handle ?? "").trim().replace(/^@/, "");
  return HANDLE.test(h) && !ADMIN_ONLY.has(h) ? `/${h}` : `/u/${encodeURIComponent(h)}`;
}

export function profileShareUrl(baseUrl: string, handle: string | null | undefined): string {
  return `${baseUrl.replace(/\/+$/, "")}${profileLinkPath(handle)}`;
}
