"use client";

import dynamic from "next/dynamic";

/** The hero videos editor, fetched only when /admin opens its tab — off the first-load budget. */
export const HeroVideosEditorLazy = dynamic(() => import("./hero-videos-editor").then((m) => m.HeroVideosEditor), {
  ssr: false,
  loading: () => <p className="text-xs text-muted-foreground">Loading…</p>,
});
