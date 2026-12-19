/**
 * Wallpapers in the app (owner 2026-12-19: "make the wallpaper for the iOS cause Wallpapers shows coming soon") — the
 * website's library (GET /api/v1/app/wallpapers), saved to Photos through its one download door (/api/wallpaper?dl=1).
 * Pure rules, tested; the screen does the I/O. Nothing here sells anything or points to buying (App Store 3.1.1).
 */
import type { AppWallpaper } from "@frenzsave/sdk";

export const ALL = "All";

/** The chips: All, then the library's categories in its own order. */
export function categoryChips(categories: string[]): string[] {
  return [ALL, ...categories.filter((c) => c && c !== ALL)];
}

/** The grid for a chip and a search ("" = everything). */
export function filterWallpapers(list: AppWallpaper[], category: string, query: string): AppWallpaper[] {
  const q = query.trim().toLowerCase();
  return list.filter(
    (w) =>
      (category === ALL || w.category === category) &&
      (!q || w.name.toLowerCase().includes(q) || w.category.toLowerCase().includes(q) || w.credit.toLowerCase().includes(q)),
  );
}

/** Its real size ("1170 × 2532"), or null when it was never measured — never a guessed "4K". */
export function sizeLabel(w: Pick<AppWallpaper, "width" | "height">): string | null {
  return w.width && w.height ? `${w.width} × ${w.height}` : null;
}

/** The grid tile's shape: the picture's own, kept inside phone-ish bounds so the grid stays even. */
export function tileRatio(w: Pick<AppWallpaper, "width" | "height">): number {
  if (!w.width || !w.height) return 9 / 16;
  return Math.min(1, Math.max(9 / 19.5, w.width / w.height));
}

/** The line under the title: how many free saves a day, or nothing when there's no cap. */
export function allowanceLine(dailyLimit: number): string | null {
  return dailyLimit > 0 ? `Save up to ${dailyLimit} wallpapers a day, free.` : null;
}

/** A file name Photos accepts. */
export function wallpaperFileName(saveId: string, contentType: string | null): string {
  const ext = contentType?.includes("png") ? "png" : contentType?.includes("webp") ? "webp" : "jpg";
  return `frenz-wallpaper-${saveId.replace(/[^a-z0-9-]/gi, "")}.${ext}`;
}

/** The sentence for a refused save: the server's own words when it sent some (the iPhone gets no upgrade pitch). */
export function saveRefusal(status: number, body: unknown): string {
  const said = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : null;
  if (said) return said;
  if (status === 429) return "That's your free wallpapers for today. The count resets at midnight UTC.";
  if (status === 403) return "This wallpaper can't be saved here.";
  if (status === 404) return "This wallpaper isn't available any more.";
  return "That didn't save. Check your connection and try again.";
}
