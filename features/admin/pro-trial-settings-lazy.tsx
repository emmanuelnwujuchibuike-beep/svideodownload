"use client";

import dynamic from "next/dynamic";

/** Admin → Pricing → Pro free trial, fetched only when its tab renders — off /admin's first-load budget. */
export const ProTrialSettingsLazy = dynamic(() => import("./pro-trial-settings").then((m) => m.ProTrialSettings), {
  ssr: false,
  loading: () => <p className="text-xs text-muted-foreground">Loading…</p>,
});
