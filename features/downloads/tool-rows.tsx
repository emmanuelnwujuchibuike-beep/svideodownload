import { Clapperboard, ImageIcon } from "lucide-react";
import type { ReactNode } from "react";

import { CUBE_CELL, CUBE_ICON, CubeFace } from "@/features/downloads/hero-tiles";
import { TapOnceLink } from "@/features/ui/tap-once-link";
import { WallpaperNewBadge } from "@/features/downloads/wallpaper-new-badge";

/**
 * Frenz AI and Wallpapers — two of the four cubes in the hero row (features/downloads/hero-tiles.tsx).
 *
 * History: 2026-10-19 two 150 px showcase tiles that played promotion media; 2026-11-01 two static glass rectangles
 * ("both should be light glass … should warm up after landing … behave like the multi link button"); 2026-11-27 the soft
 * gradient cards of the owner's design file; 2026-12-01 (owner) cubes like the Aurum dashboard's quick actions, "all
 * buttons' descriptions shortened to one word" — so each is now an icon cube and one word: AI, Wallpapers. The longer
 * lines are gone from the page; the links' `aria-label`s keep the full names for screen readers.
 *
 * Still static: no fetch, no timer, no animation at rest. Each page is warmed once the landing has LOADED (`warmOnIdle`
 * → afterPageLoad) and again on press; the cell shrinks on press. The loading stripe shows the tap went through
 * (owner, 2026-11-29: "sometimes the Frenz AI button doesn't tap on pwa"). The icons are a clapperboard and a picture,
 * never a sparkle (owner rule — lib/platform/no-sparkles-icon.test.ts).
 */
export function ToolRows({ wallpaperTimes = [] }: { wallpaperTimes?: number[] }) {
  return (
    <>
      <ToolCube href="/ai" track="ai_clicked" name="Frenz AI" label="AI" primary icon={<Clapperboard {...CUBE_ICON} aria-hidden />} />
      <ToolCube href="/wallpapers" track="wallpapers_clicked" name="Wallpapers" label="Wallpapers" icon={<ImageIcon {...CUBE_ICON} aria-hidden />}>
        {/* owner 2026-12-10: "+N new" — real wallpapers newer than this device's last visit; entering /wallpapers clears it (WallpapersSeen) */}
        {wallpaperTimes.length ? <WallpaperNewBadge times={wallpaperTimes} /> : null}
      </ToolCube>
    </>
  );
}

function ToolCube({ href, track, name, label, icon, primary = false, children }: { href: string; track: string; name: string; label: string; icon: ReactNode; primary?: boolean; children?: ReactNode }) {
  return (
    <TapOnceLink
      href={href}
      prefetch={false}
      warmOnIdle
      spinner={false}
      // the loading stripe from the tap until the next page takes over
      stripe
      data-track={track}
      aria-label={name}
      className={CUBE_CELL}
    >
      <CubeFace primary={primary} label={label} icon={icon}>
        {children}
      </CubeFace>
    </TapOnceLink>
  );
}
