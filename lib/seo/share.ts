/*
  The site-wide title and link-preview sentence — moved here from app/layout.tsx (2026-10-29) so the landing page can
  carry them in its OWN metadata (its canonical and og:url are "/" — no other page may inherit those any more).
*/

/** The one sentence every Frenzsave link preview carries (owner, 2026-10-07). */
export const SHARE_DESCRIPTION =
  "Download, earn credits to cash, chat and meet up, make AI videos and download wallpapers — all for free on Frenzsave.";
/** The one title every Frenzsave link preview and the browser tab carry (owner, 2026-10-07). */
export const SHARE_TITLE = "Frenzsave — Download, Earn Credits to Cash, Chat & Make AI Videos";
/**
 * The homepage's SEARCH title — the same promise in under 60 characters (SEO brief, 2026-11-28: Google cuts longer
 * titles). Link previews keep SHARE_TITLE above, which has room to say it all.
 */
export const HOME_SEARCH_TITLE = "Frenzsave — Save Videos, Earn, Chat & Make AI Videos";
