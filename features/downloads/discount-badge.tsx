"use client";

import { useEffect, useState } from "react";

/**
 * The live promotion's "N% OFF" on the Advertise on Frenz pill (owner, 2026-11-29). The landing and /downloads are
 * static pages — built at deploy, rebuilt when an admin saves a promotion — so nothing rebuilds them the moment a
 * promotion ENDS. This badge therefore checks the end itself: past it, it is gone, and if the end comes while the page is
 * open it leaves at that moment. A discount that has ended is never shown.
 */
export function DiscountBadge({ percent, endsAt }: { percent: number; endsAt: string | null }) {
  const end = endsAt ? Date.parse(endsAt) : NaN;
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (!Number.isFinite(end)) return;
    const left = end - Date.now();
    if (left <= 0) {
      setOver(true);
      return;
    }
    // setTimeout tops out at ~24.8 days; a later end is re-checked on the next visit
    if (left > 2_147_000_000) return;
    const t = window.setTimeout(() => setOver(true), left);
    return () => window.clearTimeout(t);
  }, [end]);

  if (over) return null;
  return (
    <span className="pointer-events-none absolute -right-1.5 -top-2.5 rounded-full bg-[#ffd84d] px-1.5 py-0.5 text-[10px] font-extrabold leading-none tracking-wide text-[#1c1300] shadow-[0_2px_6px_rgba(0,0,0,0.18)] ring-2 ring-white dark:ring-neutral-900">
      {percent}% OFF
    </span>
  );
}
