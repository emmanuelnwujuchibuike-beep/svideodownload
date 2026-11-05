"use client";

import dynamic from "next/dynamic";

/** "More from Frenz Studio" links editor, fetched only when /admin renders the Landing panel — off the first-load budget. */
export const StudioLinksEditorLazy = dynamic(() => import("./studio-links-editor").then((m) => m.StudioLinksEditor), {
  ssr: false,
  loading: () => <p className="text-xs text-muted-foreground">Loading…</p>,
});
