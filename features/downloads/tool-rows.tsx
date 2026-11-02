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
    // pb-2: room under the floating cards for their glow line (app/globals.css .frenz-tool-glow) before Batch download
    <div className={cn("flex gap-3 pb-2", className)}>
      <ToolCard href="/ai" track="ai_clicked" icon={<VideoIcon size={18} />} title="Frenz AI" description="Turn photos and words into videos" />
      <ToolCard href="/wallpapers" track="wallpapers_clicked" icon={<ImageIcon size={18} />} title="Wallpapers" description="Fresh HD looks for your lock screen" />
    </div>
  );
}

function ToolCard({ href, track, icon, title, description }: { href: string; track: string; icon: ReactNode; title: string; description: string }) {
  return (
    <TapOnceLink
      href={href}
      prefetch={false}
      warmOnIdle
      spinner={false}
      data-track={track}
      className="frenz-nav-glass frenz-nav-glass--static frenz-tool-glow flex min-w-0 flex-1 flex-col gap-1.5 rounded-[20px] px-3 py-3 text-left text-frenz-ink no-underline transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet"
    >
      {/* icon beside the title; on a phone under 360 px (a ~138 px card) the icon sits above it, so "Wallpapers" is never cut */}
      <span className="flex flex-col items-start gap-1.5 min-[360px]:flex-row min-[360px]:items-center min-[360px]:gap-2.5">
        <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-frenz-violet/10 text-frenz-violet">
          {icon}
        </span>
        <span className="min-w-0 text-[15px] font-bold">{title}</span>
      </span>
      <span className="text-[12.5px] leading-snug text-frenz-muted">{description}</span>
    </TapOnceLink>
  );
}
