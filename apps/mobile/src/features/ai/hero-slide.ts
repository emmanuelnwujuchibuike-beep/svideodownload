/**
 * Which admin showcase slide heads an AI video page. No imports beyond a type, so it is tested on its own.
 * The slides are the website's Frenz AI hero (set by the admin); the page shows the one about its own tool.
 */
import type { AiShowcaseSlide } from "@frenzsave/sdk";

/** The slide for this page: the one about its tool, else one about the other video tool, else the first. */
export function heroSlide(slides: readonly AiShowcaseSlide[], photoMode: boolean): AiShowcaseSlide | null {
  const want = photoMode ? "image-to-video" : "text-to-video";
  const other = photoMode ? "text-to-video" : "image-to-video";
  const shown = slides.filter((s) => s.image || s.video);
  return shown.find((s) => s.target === want) ?? shown.find((s) => s.target === other) ?? shown[0] ?? null;
}
