"use client";

import { useWarmReels } from "@/features/reels/warm-reels";

/** For a SERVER-rendered grid (Discover's Explore videos): makes its first videos ready to open instantly (warm-reels.ts). */
export function WarmReels({ ids }: { ids: string[] }) {
  useWarmReels(ids);
  return null;
}
