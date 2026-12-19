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
 * so they are the authorized source the app can support. A post link
 * (frenzsave.com/p/<id>) opens the post from the website's own route
 * (GET /api/posts/:id/feed-item, Bearer-capable) and can be kept in the member's
 * Saved (owner 2026-12-19: "make users can also save Frenz post"); any other
 * Frenz link says plainly that only post links can be saved.
 */

export const FRENZ_HOSTS = ["frenzsave.com", "www.frenzsave.com"] as const;

export type LinkCheck =
  | { kind: "empty" }
  | { kind: "invalid"; message: string }
  /** A Frenz post link: the screen opens the post and offers Save. */
  | { kind: "frenz-post"; url: string; postId: string; message: null }
  /** Another Frenz link (a profile, a page): not a post, so nothing to save. */
  | { kind: "frenz"; url: string; message: string }
  | { kind: "third-party"; host: string; message: string };

export const MESSAGES = {
  invalid: "That doesn't look like a link. Try a full address, like https://…",
  frenz: "That Frenz link isn't a post. Paste a post link, like frenzsave.com/p/…",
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
    const postId = frenzPostId(url);
    if (postId) return { kind: "frenz-post", url: url.toString(), postId, message: null };
    return { kind: "frenz", url: url.toString(), message: MESSAGES.frenz };
  }
  return { kind: "third-party", host, message: MESSAGES.thirdParty };
}

/** The post id in a Frenz post link (/p/<id>, as the app's and the website's Share buttons make them). */
export function frenzPostId(url: URL): string | null {
  const m = /^\/p\/([A-Za-z0-9-]{1,64})\/?$/.exec(url.pathname);
  return m ? m[1]! : null;
}
