/**
 * The app loader's rules (owner 2026-12-18: "set up app loader"), pure so they can be tested. After the website's
 * boot splash (features/app-shell/boot-splash.tsx): the Frenz F, centred, on white (dark: #050816), no glow; it
 * leaves with a short fade the moment the app is ready, and never holds the app hostage.
 */
export const LOADER_BG = { light: "#FFFFFF", dark: "#050816" } as const;
/** The mark's width: the same as the native splash's `imageWidth`, so the hand-over doesn't jump. */
export const LOADER_MARK = 160;
/** The fade out (the website's `.4s ease`). */
export const LOADER_FADE_MS = 400;
/** The F's lift out of the splash, before the word starts to build under it. */
export const LOADER_LIFT_MS = 260;
/**
 * Shown at least this long: the F lifts and the whole word assembles before the app is shown (the website's boot
 * cover also stays for its assembly). Fonts and the feed load meanwhile, so it costs nothing on a normal start.
 */
export const LOADER_MIN_MS = 1850;
/** Whatever happens, the app shows after this (the website's failsafe is 6 s). */
export const LOADER_MAX_MS = 6000;

/** The light that sweeps across the F while it waits (one pass, then a rest). */
export const LOADER_SHEEN_MS = 1500;
export const LOADER_SHEEN_REST_MS = 500;
/** The slim progress line only shows on a slow start: a fast start is just the F. */
export const LOADER_BAR_DELAY_MS = 700;
/**
 * Owner 2026-12-18: "the feed video [should] load before it opens like TikTok — it opens and the media instantly
 * starts playing". Once the app itself is ready the loader waits, at most this long, for the feed's first page and
 * its first video's first frame, so the feed opens already playing.
 */
export const LOADER_FEED_WAIT_MS = 2500;

/** Ready to leave: the fonts are in (or failed — the system font is fine) and the saved sign-in has been read. */
export function loaderReady(fonts: { loaded: boolean; error: boolean }, auth: string): boolean {
  return (fonts.loaded || fonts.error) && auth !== "loading";
}

/** Leave once the app is ready and the feed is ready (or has had its time), or the failsafe fires. */
export function loaderLeaves(s: { appReady: boolean; feedReady: boolean; feedWaitOver: boolean; failsafe: boolean }): boolean {
  return s.failsafe || (s.appReady && (s.feedReady || s.feedWaitOver));
}
