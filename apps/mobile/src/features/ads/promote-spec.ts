/**
 * Promote a post from the app (owner, 2026-12-19: "ad can be created directly from a post and it publish everywhere,
 * just like TikTok and Snapchat, without uploading separate video … select duration, format, type (by view and duration),
 * region and payment"). Pure, so it is tested. The server decides everything that costs money: these only shape the
 * choices it offered (GET /api/ads/promote) and say them in words. The price shown before "Get price" is the admin's own
 * Everywhere price for that period, read from the menu; by views the app shows the rate, and the database's locked quote
 * is the amount paid.
 */
import type { PromoteMenu } from "@frenzsave/sdk";

export type PromoteModel = "fixed_period" | "views_based";
export type Views = NonNullable<PromoteMenu["menu"]["views"]>;

/** The number choices for views: the smallest, then 5×, 10×, 50×, 100× it — each a whole step and within the limit. */
export function viewPresets(v: Views): number[] {
  const out: number[] = [];
  for (const k of [1, 5, 10, 50, 100]) {
    const n = Math.ceil((v.min * k) / v.step) * v.step;
    if (n <= v.max && !out.includes(n)) out.push(n);
  }
  return out;
}

/** One step up or down, kept inside the limits and on a step. */
export function stepTarget(v: Views, current: number, dir: 1 | -1): number {
  const n = Math.round(current / v.step) * v.step + dir * v.step;
  return Math.min(v.max, Math.max(v.min, n));
}

/** "Everywhere" choices the screen offers: by days always when there are periods; by views when the admin sells views. */
export function promoteModels(m: PromoteMenu["menu"]): PromoteModel[] {
  const out: PromoteModel[] = [];
  if (m.periods.length) out.push("fixed_period");
  if (m.views && m.views.periods.length) out.push("views_based");
  return out;
}

/** The periods for the chosen type. */
export function promotePeriods(m: PromoteMenu["menu"], model: PromoteModel): { id: string; name: string; priceMinor: number | null }[] {
  if (model === "views_based") return (m.views?.periods ?? []).map((p) => ({ id: p.duration_id, name: p.name, priceMinor: null }));
  return m.periods.map((p) => ({ id: p.duration_id, name: p.name, priceMinor: p.price_minor }));
}

/** Where it shows, in words: "Feed, Reels and 3 more". */
export function placesLine(names: readonly string[]): string {
  if (!names.length) return "Nowhere right now";
  if (names.length <= 3) return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

/** What plays, for a video: the shortest cut it gets anywhere. Null = it plays whole everywhere (or it's a photo). */
export function playLine(kind: "video" | "image", durationSec: number | null, placements: readonly { playSeconds: number | null }[]): string | null {
  if (kind !== "video" || !durationSec) return null;
  const cuts = placements.map((p) => p.playSeconds).filter((s): s is number => typeof s === "number" && s < durationSec);
  if (!cuts.length) return null;
  return `Your ad plays the first ${Math.min(...cuts)}s, then "Watch full video" opens your post.`;
}

/** A thousand-separated count ("10,000 views"). */
export const viewsText = (n: number) => `${n.toLocaleString("en-US")} views`;
