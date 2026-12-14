/* Self-hosted latin files (lib/social/fonts), not next/font/google: the Google
   loader fetches over the network during `next build` and a bad answer failed
   the CI deploy (2026-12-14). Same files Google serves, same weights. */
import localFont from "next/font/local";

import type { ChatFontStyle } from "@/lib/social/chat-appearance";

/**
 * The actual typeface for each of the 10 chat font styles — kept in its own
 * file, separate from lib/social/chat-appearance.ts (imported by the API
 * route's zod schema), so a server route validating a PATCH body never pulls
 * in font-loading machinery it has no use for.
 *
 * Only ONE weight per family, latin subset, `display: "swap"` — next/font
 * only actually downloads a family's font file once something on the page
 * renders text with its generated class, so loading 8 extra families here
 * costs nothing for the vast majority of visitors who never open this
 * picker or whose chosen style is "default"/"minimal" (both font-free).
 */
const merriweather = localFont({ src: "./fonts/merriweather-latin.woff2", weight: "400", display: "swap", adjustFontFallback: "Times New Roman" });
const playfair = localFont({ src: "./fonts/playfair-display-latin.woff2", weight: "500", display: "swap", adjustFontFallback: "Times New Roman" });
const inter = localFont({ src: "./fonts/inter-latin.woff2", weight: "400", display: "swap" });
const quicksand = localFont({ src: "./fonts/quicksand-latin.woff2", weight: "500", display: "swap" });
const poppins = localFont({ src: "./fonts/poppins-latin.woff2", weight: "600", display: "swap" });
const robotoMono = localFont({ src: "./fonts/roboto-mono-latin.woff2", weight: "400", display: "swap" });
const caveat = localFont({ src: "./fonts/caveat-latin.woff2", weight: "600", display: "swap" });
const comicNeue = localFont({ src: "./fonts/comic-neue-latin.woff2", weight: "700", display: "swap" });

/** `default` reuses whatever the app's own body font already is (Plus Jakarta
 *  Sans, set globally in app/layout.tsx) — empty class, zero extra load.
 *  `minimal` is a plain system-font stack via Tailwind's arbitrary-value
 *  syntax — also zero extra load, just a different (still-free) family. */
export const FONT_STYLE_CLASS: Record<ChatFontStyle, string> = {
  default: "",
  classic: merriweather.className,
  elegant: playfair.className,
  modern: inter.className,
  rounded: quicksand.className,
  bold: poppins.className,
  minimal: "font-[ui-sans-serif,system-ui,sans-serif]",
  mono: robotoMono.className,
  handwritten: caveat.className,
  playful: comicNeue.className,
};
