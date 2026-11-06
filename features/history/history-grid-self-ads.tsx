"use client";

import dynamic from "next/dynamic";
import { HouseAd } from "@/features/ads-platform/serve/house-ad-lazy";
import type { ReactNode } from "react";

import { useSlotProvider, type SlotState } from "@/features/ads-platform/serve/use-slot-provider";

const SelfAdBanner = dynamic(() => import("@/features/ads-platform/serve/self-ad-banner").then((m) => m.SelfAdBanner), { ssr: false });

/**
 * A paid ad tile INSIDE the History grid (owner, 2026-10-09: "Add an ad slot in
 * the history grid, that stays like a history post with the same grid size …
 * one in every 4 square grid").
 *
 * Three downloads, then one ad: the ad is the 4th, 8th, 12th… square of each
 * section, a grid cell like any other, so the grid's columns and gaps never
 * change. Slot `history_grid`, placement `history_grid` (migration 0207) — an
 * advertiser picks it in /advertise once an admin has priced it.
 *
 * With no live campaign, one Frenzsave house ad per section (owner, 2026-11-06). Never an empty square.
 */
export const HISTORY_GRID_AD_EVERY = 4;

export function useHistoryGridAds(): SlotState {
  return useSlotProvider("history_grid", "history").state;
}

/**
 * The tiles with an ad after every 3 of them. `tiles` are already-rendered
 * GalleryTiles; `ads` is the slot state from `useHistoryGridAds` (called once
 * per gallery, so every section shares one resolve). `section` keeps keys
 * unique and offsets the rotation so neighbouring ad tiles differ.
 */
/**
 * `frenz`: the redesigned History grid (2026-10-18) — the ad tile takes exactly the download tiles' shape
 * (3:4, square corners, rounded only from sm), so it sits in the grid like one of them (owner 2026-10-19:
 * "the video ad doesn't fit in the new history grid").
 */
export function withGridAds(tiles: readonly ReactNode[], ads: SlotState, section = 0, frenz = false): ReactNode[] {
  if (ads.status === "ready" && ads.provider === "house") {
    // once per section, and only after a full row's worth of downloads: a house ad is an invitation, not a pattern
    if (tiles.length < HISTORY_GRID_AD_EVERY - 1) return [...tiles];
    const out = [...tiles];
    out.splice(HISTORY_GRID_AD_EVERY - 1, 0, <HouseAd key={`history-grid-house-${section}`} slot="history_grid" variant="tile" />);
    return out;
  }
  if (ads.status !== "ready" || ads.provider !== "frenzsave" || ads.ads.length === 0) return [...tiles];
  const out: ReactNode[] = [];
  let n = 0;
  tiles.forEach((tile, i) => {
    out.push(tile);
    if ((i + 1) % (HISTORY_GRID_AD_EVERY - 1) === 0) {
      out.push(
        <div key={`history-grid-ad-${section}-${n}`} data-ad-slot="history_grid" data-ad-provider="frenzsave">
          <SelfAdBanner ads={ads.ads} rules={ads.rules} placement="history_grid" page="history" variant="tile" startAt={section + n} className={frenz ? "aspect-[3/4] rounded-none sm:rounded-lg" : undefined} />
        </div>,
      );
      n++;
    }
  });
  return out;
}
