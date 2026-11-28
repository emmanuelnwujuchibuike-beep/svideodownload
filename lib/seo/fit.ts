import type { Metadata } from "next";

/**
 * Search-result lengths (SEO brief, 2026-11-28: "every page a unique title tag under 60 characters, a unique meta
 * description under 155"). The audit of the 88 sitemap pages found 35 titles and 18 descriptions over — mostly because
 * the root layout's template adds " · Frenzsave" (app/layout.tsx) to a title that was already long.
 *
 * `fitTitle` keeps a title whole whenever it can: with the brand suffix if it fits, alone (absolute) if only that fits,
 * otherwise cut at its own natural break (" — ", " · ", ": ") so it still reads as a title — never mid-word.
 * `fitDescription` ends at a sentence when one fits, otherwise at a word, with an ellipsis.
 */
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 155;
const SUFFIX = " · Frenzsave";

/** The title text a page will finally show for `title` under the root template. */
export function renderedTitle(title: Metadata["title"]): string {
  if (!title) return "";
  if (typeof title === "string") return `${title}${SUFFIX}`;
  if ("absolute" in title && title.absolute) return title.absolute;
  return "";
}

export function fitTitle(raw: string): Metadata["title"] {
  const t = raw.replace(/\s*·\s*Frenzsave\s*$/, "").trim();
  if (t.length + SUFFIX.length <= TITLE_MAX) return t;
  if (t.length <= TITLE_MAX) return { absolute: t };
  for (const sep of [" — ", " · ", " | ", ": ", " – ", " - "]) {
    const i = t.lastIndexOf(sep, TITLE_MAX);
    if (i >= 20) {
      const cut = t.slice(0, i).trim();
      return cut.length + SUFFIX.length <= TITLE_MAX ? cut : { absolute: cut };
    }
  }
  const at = t.lastIndexOf(" ", TITLE_MAX - 1);
  return { absolute: `${t.slice(0, at > 20 ? at : TITLE_MAX - 1).replace(/[,;:—–-]$/, "").trim()}…` };
}

export function fitDescription(raw: string): string {
  const d = raw.replace(/\s+/g, " ").trim();
  if (d.length <= DESCRIPTION_MAX) return d;
  const head = d.slice(0, DESCRIPTION_MAX);
  const sentence = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  if (sentence >= 80) return head.slice(0, sentence + 1);
  const at = head.lastIndexOf(" ", DESCRIPTION_MAX - 1);
  return `${head.slice(0, at).replace(/[,;:—–-]$/, "").trim()}…`;
}
