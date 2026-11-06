"use client";

import dynamic from "next/dynamic";

/** Admin → Ads, one tab per job (owner, 2026-11-06). Each tab's code loads only when that tab is opened. */
export const AdTrialSettingsLazy = dynamic(() => import("./ad-growth-controls").then((m) => m.AdTrialSettings), { ssr: false });
export const AdReferralSettingsLazy = dynamic(() => import("./ad-growth-controls").then((m) => m.AdReferralSettings), { ssr: false });
export const AdCaseStudiesLazy = dynamic(() => import("./ad-growth-controls").then((m) => m.AdCaseStudies), { ssr: false });
export const AdHouseStatsLazy = dynamic(() => import("./ad-growth-controls").then((m) => m.AdHouseStats), { ssr: false });
