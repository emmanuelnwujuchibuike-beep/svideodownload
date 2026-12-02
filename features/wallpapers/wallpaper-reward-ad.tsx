"use client";

import { Crown } from "lucide-react";
import Link from "next/link";

import { WALLPAPER_PRO_ONLY_MESSAGE, WALLPAPER_PRO_ONLY_TITLE, wallpaperLimitMessage } from "@/lib/wallpapers-limits";

/** Shown instead of an ad when the day's allowance is already spent. */
export function WallpaperLimitSheet({ limit, onClose }: { limit: number; onClose: () => void }) {
  return <WallpaperUpgradeSheet title="You've used today's free wallpapers" body={wallpaperLimitMessage(limit)} onClose={onClose} />;
}

/** Shown when a Free visitor taps Download on an admin-uploaded (Pro-only) wallpaper. */
export function WallpaperProSheet({ onClose }: { onClose: () => void }) {
  return <WallpaperUpgradeSheet title={WALLPAPER_PRO_ONLY_TITLE} body={WALLPAPER_PRO_ONLY_MESSAGE} onClose={onClose} />;
}

function WallpaperUpgradeSheet({ title, body, onClose }: { title: string; body: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={onClose}>
      <div
        className="w-full max-w-sm animate-in fade-in slide-in-from-bottom-4 rounded-3xl bg-card p-5 shadow-2xl duration-200 motion-reduce:animate-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-amber-500 text-white shadow-lg shadow-amber-500/25">
            <Crown className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="font-bold">{title}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{body}</p>
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={onClose} className="btn-lux btn-lux-secondary flex-1 justify-center">
            Not now
          </button>
          <Link href="/pricing" className="btn-lux btn-lux-primary flex-1 justify-center">
            See plans
          </Link>
        </div>
      </div>
    </div>
  );
}
