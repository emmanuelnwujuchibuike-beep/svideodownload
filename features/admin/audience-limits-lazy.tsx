"use client";

import dynamic from "next/dynamic";

/** Admin → Download limits / Batch limits, fetched only when their tab renders — off /admin's first-load budget. */
export const AudienceLimitsLazy = dynamic(() => import("./audience-limits-editor").then((m) => m.AudienceLimitsEditor), {
  ssr: false,
  loading: () => <p className="text-xs text-muted-foreground">Loading…</p>,
});
