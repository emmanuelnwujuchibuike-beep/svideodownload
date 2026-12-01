import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The four door tiles under the paste card on the landing and the Download page (owner, 2026-12-01: "the landing and
 * Download page hero buttons should be arranged like the Aurum dashboard buttons … in cubes — More from Frenz Studio,
 * Frenz AI, Wallpapers and Advertise on Frenzsave. All buttons' descriptions shortened to one word").
 *
 * One row of cubes with one word under each — the Aurum quick-action row (Aurum capital/src/dashboard.html `.qa-row`):
 * a soft light-glass cube (globals.css `.fz-cube`), one primary in the brand dark (Frenz AI), the icons at the Aurum stroke
 * (2.3, 25 px) — Aurum's SHAPES, never its colours.
 * Left to right: Studio (features/more-from-studio/studio-more.tsx), AI and Wallpapers (features/downloads/tool-rows.tsx),
 * Advertise (features/downloads/promote-button.tsx). With no Studio link enabled the row is three cubes, evenly spread.
 *
 * Static paint only: no fetch, no timer, no animation at rest, no new client code.
 */
export const CUBE_ICON = { size: 25, strokeWidth: 2.3 } as const;

/** One cube and its word. `children` sit inside the cube (the badge of a live discount). */
export function CubeFace({ icon, label, primary = false, children }: { icon: ReactNode; label: string; primary?: boolean; children?: ReactNode }) {
  return (
    <>
      <span aria-hidden className={cn("fz-cube relative flex aspect-square w-full max-w-[76px] items-center justify-center rounded-[22px]", primary && "fz-cube--brand")}>
        {icon}
        {children}
      </span>
      <span className="fz-cube-label">{label}</span>
    </>
  );
}

/** The cell a cube and its word sit in: a press shrinks it, the focus ring follows the cube's corners. */
export const CUBE_CELL =
  "group flex min-w-0 flex-col items-center gap-2 rounded-[22px] text-center no-underline touch-manipulation transition-transform duration-150 active:scale-[0.96] data-[pending]:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet focus-visible:ring-offset-2";

export function HeroTiles({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <nav aria-label="More from Frenz" className={cn("mx-auto grid max-w-md grid-cols-[repeat(auto-fit,minmax(64px,1fr))] items-start gap-x-3 gap-y-2 px-1", className)}>
      {children}
    </nav>
  );
}
