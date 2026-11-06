"use client";

import dynamic from "next/dynamic";

export const AdGrowthControlsLazy = dynamic(() => import("./ad-growth-controls").then((m) => m.AdGrowthControls), { ssr: false });
