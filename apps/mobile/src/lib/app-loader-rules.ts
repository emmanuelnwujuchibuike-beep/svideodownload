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
/** Shown at least this long once it is up, so a fast start doesn't flicker. */
export const LOADER_MIN_MS = 350;
/** Whatever happens, the app shows after this (the website's failsafe is 6 s). */
export const LOADER_MAX_MS = 6000;

/** Ready to leave: the fonts are in (or failed — the system font is fine) and the saved sign-in has been read. */
export function loaderReady(fonts: { loaded: boolean; error: boolean }, auth: string): boolean {
  return (fonts.loaded || fonts.error) && auth !== "loading";
}
