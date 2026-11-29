import type { ReactNode } from "react";

import { ImageIcon, VideoIcon } from "@/features/frenz-ui/icons";
import { TapOnceLink } from "@/features/ui/tap-once-link";
import { cn } from "@/lib/utils";

/**
 * Frenz AI and Wallpapers on the landing and the Download page — two glass rectangles side by side, Frenz AI on the
 * left and Wallpapers on the right, in one row between the paste card and Batch download (owner, 2026-11-01: "The
 * Wallpaper and Ai button should both be static and don't rotate … both should be light glass like the bottom NAV,
 * very light and both should warm up after landing, the both button should behave like the multi link button but they
 * should be above the multi link button. Put a clear understandable charming description in both buttons" — then
 * "I said flex, left and right … the Wallpaper should be right rectangular while the Frenz AI button should be left
 * rectangular in same row").
 *
 * They replace the two 150 px showcase tiles, which played the admin's promotion media and rotated the last 10
 * wallpapers — a promotion read and a wallpaper read on the server, a media driver and an image rotator on the client.
 * Now: text, icons and the bottom nav's glass (`--static`: no live blur on a scrolling page). No fetch, no timer, no
 * animation at rest. Each page is warmed once the landing has LOADED (`warmOnIdle` → afterPageLoad) and again on press;
 * the press shrinks the card as Batch download does. No spinner inside a card (nothing in it turns) — the page's
 * loading stripe shows the tap went through. The icons are the video and picture glyphs, never a sparkle (owner rule —
 * lib/platform/no-sparkles-icon.test.ts).
 */
export function ToolRows({ className }: { className?: string }) {
  return (
    // pb-2: room under the floating cards for their lift shadow (the nav's glass, app/globals.css .frenz-nav-glass) before Batch download
    <div className={cn("flex gap-3 pb-2", className)}>
      <ToolCard href="/ai" track="ai_clicked" icon={<VideoIcon size={24} />} title="Frenz AI" description="Turn photos and words into videos" />
      <ToolCard href="/wallpapers" track="wallpapers_clicked" icon={<ImageIcon size={24} />} title="Wallpapers" description="Fresh HD looks for your lock screen" wall />
    </div>
  );
}

/*
  🔴 2026-11-27 (owner's design file, design/frenzsave-design.zip): the soft gradient card — Frenz AI leans blue, Wallpapers
  leans violet, 28 px corners, a thin lilac edge, a frosted 52 px icon tile, the title in #14141F and the description in
  #5B5F7A, a 0.97 press. No shadow and no glow anywhere (globals.css .fz-soft).
*/
function ToolCard({ href, track, icon, title, description, wall = false }: { href: string; track: string; icon: ReactNode; title: string; description: string; wall?: boolean }) {
  return (
    <TapOnceLink
      href={href}
      prefetch={false}
      warmOnIdle
      spinner={false}
      // the loading stripe from the tap until Frenz AI / Wallpapers takes over (owner, 2026-11-29: "sometimes the Frenz
      // AI button doesn't tap on pwa") — on a slow start the tap had no visible answer, so it read as ignored
      stripe
      data-track={track}
      className={cn(
        "fz-soft flex min-w-0 flex-1 flex-col rounded-[28px] p-4 text-left no-underline transition-transform duration-200 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet min-[380px]:p-[18px]",
        wall && "fz-soft--wall",
      )}
    >
      <span aria-hidden className="fz-icon-tile mb-3 flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[18px] min-[380px]:mb-4">
        {icon}
      </span>
      <span className="min-w-0 text-[17px] font-bold tracking-[-0.01em] min-[380px]:text-[18px]">{title}</span>
      <span className="fz-soft-muted mt-1 text-[13px] leading-[1.4] min-[380px]:text-[14px]">{description}</span>
    </TapOnceLink>
  );
}
