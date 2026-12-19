"use client";

import dynamic from "next/dynamic";

/** Admin → App saves & ads, fetched only when its tab renders — off /admin's first-load budget. */
export const AppLimitsLazy = dynamic(() => import("./app-limits-editor").then((m) => m.AppLimitsEditor), {
  ssr: false,
  loading: () => <p className="text-xs text-muted-foreground">Loading…</p>,
});
