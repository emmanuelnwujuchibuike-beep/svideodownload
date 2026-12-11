"use client";

import { useEffect, useState } from "react";

/**
 * "+N new" on the Wallpapers cube (owner, 2026-12-10). `times` are the publish times of the newest real wallpapers
 * (lib/wallpapers-new.ts, read when the page was generated). The count is those newer than this device's last visit to
 * /wallpapers; a device that never went there counts the last 7 days. Entering /wallpapers (the cube's tap, or the page
 * itself — markWallpapersSeen) clears it. Nothing is drawn on the server or before the count is known, and it sits on the
 * cube's corner (absolute) — no layout shift, no request.
 */
const SEEN_KEY = "frenz:wallpapers-seen-at";
const FIRST_VISIT_DAYS = 7;
const CHANGE = "frenz:wallpapers-seen";

export function markWallpapersSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, String(Date.now()));
    window.dispatchEvent(new Event(CHANGE));
  } catch {
    /* private mode: the badge simply stays until the page is regenerated */
  }
}

function seenAt(): number {
  try {
    const v = Number(localStorage.getItem(SEEN_KEY));
    if (Number.isFinite(v) && v > 0) return v;
  } catch {
    /* unreadable: treated as a first visit */
  }
  return Date.now() - FIRST_VISIT_DAYS * 86_400_000;
}

export function WallpaperNewBadge({ times }: { times: number[] }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const update = () => {
      const since = seenAt();
      setCount(times.filter((t) => t > since).length);
    };
    update();
    window.addEventListener(CHANGE, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(CHANGE, update);
      window.removeEventListener("storage", update);
    };
  }, [times]);
  if (count <= 0) return null;
  return (
    <span className="pointer-events-none absolute -right-1.5 -top-2.5 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 px-1.5 py-0.5 text-[10px] font-extrabold leading-none tracking-wide text-white shadow-[0_2px_6px_rgba(0,0,0,0.18)] ring-2 ring-white dark:ring-neutral-900">
      +{count > 99 ? "99" : count} new
    </span>
  );
}

/** Mounted on /wallpapers: being there is seeing the new ones. */
export function WallpapersSeen() {
  useEffect(() => {
    markWallpapersSeen();
  }, []);
  return null;
}
