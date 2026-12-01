"use client";

import dynamic from "next/dynamic";

/** Admin → Batch limits, fetched only when its tab renders — off /admin's first-load budget. */
export const BatchItemsLazy = dynamic(() => import("./batch-items-editor").then((m) => m.BatchItemsEditor), {
  ssr: false,
  loading: () => <p className="text-xs text-muted-foreground">Loading…</p>,
});
