/**
 * A write-up's grid cover (owner 2026-12-19: "Only caption post should show the write up as the post instead of the
 * blank display … it should show the write up as Cover just like Tiktok"). A text post has no picture, so its tile
 * draws its own words on the brand gradient. Shared by the website's grid (components/social/post-grid.tsx) and the
 * app's (apps/mobile/src/components/PostGrid.tsx) so a post reads the same on both.
 */

/** The most of a write-up a tile shows; the rest is on the post. */
export const TEXT_COVER_MAX_CHARS = 160;

export interface TextCover {
  /** The words to draw: whitespace tidied, cut at a word with an ellipsis when long. */
  text: string;
  /** Short notes draw big, long ones smaller — like TikTok's text posts. */
  size: "lg" | "md" | "sm";
  /** Line cap for the tile. */
  lines: number;
}

export function textCover(raw: string | null | undefined): TextCover | null {
  const tidy = (raw ?? "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!tidy) return null;
  let text = tidy;
  if (text.length > TEXT_COVER_MAX_CHARS) {
    const cut = text.slice(0, TEXT_COVER_MAX_CHARS);
    const space = cut.lastIndexOf(" ");
    text = `${(space > TEXT_COVER_MAX_CHARS * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
  }
  const n = text.length;
  return n <= 40 ? { text, size: "lg", lines: 4 } : n <= 90 ? { text, size: "md", lines: 6 } : { text, size: "sm", lines: 8 };
}
