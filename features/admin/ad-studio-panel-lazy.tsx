"use client";

import dynamic from "next/dynamic";

/** Admin → Ads → Apps Studio (0337), fetched only when its tab opens — kept off /admin's first-load budget. */
export const AdStudioPanelLazy = dynamic(() => import("./ad-studio-panel").then((m) => m.AdStudioPanel), {
  ssr: false,
  loading: () => <p className="text-xs text-muted-foreground">Loading Apps Studio…</p>,
});
