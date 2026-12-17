/**
 * Scan & Rewatch — what the paste box does with a link.
 *
 * App Store guideline 5.2.3: an app may not let people save, convert or download
 * media from third-party sources (YouTube, SoundCloud, Vimeo …) without those
 * sources' explicit authorization. The website's downloader handles those links;
 * the app does NOT send them anywhere — no backend call, no WebView, no redirect
 * to the website — and says so plainly instead of pretending to try.
 *
 * Frenz's own links (frenzsave.com) are content the platform hosts and governs,
 * so they are the authorized source the app can support. Resolving them to the
 * post's media is planned (a bearer-capable route is needed first); until then
 * the box says that honestly too.
 */

export const FRENZ_HOSTS = ["frenzsave.com", "www.frenzsave.com"] as const;

export type LinkCheck =
  | { kind: "empty" }
  | { kind: "invalid"; message: string }
  | { kind: "frenz"; url: string; message: string; available: false }
  | { kind: "third-party"; host: string; message: string };

export const MESSAGES = {
  invalid: "That doesn't look like a link. Try a full address, like https://…",
  frenz: "Nice find! Saving Frenz posts here is coming soon.",
  thirdParty:
    "Frenz can't save media from other apps or sites. Add your own photos and videos with the upload button instead.",
} as const;

export function checkLink(input: string): LinkCheck {
  const raw = input.trim();
  if (!raw) return { kind: "empty" };

  let url: URL;
  try {
    url = new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`,
    );
  } catch {
    return { kind: "invalid", message: MESSAGES.invalid };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    return { kind: "invalid", message: MESSAGES.invalid };
  const host = url.hostname.toLowerCase();
  if (!host.includes("."))
    return { kind: "invalid", message: MESSAGES.invalid };

  if ((FRENZ_HOSTS as readonly string[]).includes(host)) {
    return {
      kind: "frenz",
      url: url.toString(),
      message: MESSAGES.frenz,
      available: false,
    };
  }
  return { kind: "third-party", host, message: MESSAGES.thirdParty };
}
