"use client";

import dynamic from "next/dynamic";

/** "Send email now", fetched only when /admin renders the Campaigns panel — off every first-load budget. */
export const InstantEmailLazy = dynamic(() => import("./instant-email").then((m) => m.InstantEmail), {
  ssr: false,
  loading: () => <p className="text-xs text-muted-foreground">Loading…</p>,
});
