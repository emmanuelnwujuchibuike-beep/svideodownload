"use client";

import dynamic from "next/dynamic";

/** Admin → Activity → Download sites (owner, 2026-12-05) — its code loads only when the tab is opened. */
export const SiteComparisonLazy = dynamic(() => import("./site-comparison-panel").then((m) => m.SiteComparisonPanel), { ssr: false });
