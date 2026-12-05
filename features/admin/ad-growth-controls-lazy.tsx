"use client";

import dynamic from "next/dynamic";

/** Admin → Ads, one tab per job (owner, 2026-11-06). Each tab's code loads only when that tab is opened. */
export const AdTrialSettingsLazy = dynamic(() => import("./ad-growth-controls").then((m) => m.AdTrialSettings), { ssr: false });
export const AdReferralSettingsLazy = dynamic(() => import("./ad-growth-controls").then((m) => m.AdReferralSettings), { ssr: false });
export const AdCaseStudiesLazy = dynamic(() => import("./ad-growth-controls").then((m) => m.AdCaseStudies), { ssr: false });
/** Discount (owner, 2026-11-29): one switch, one percentage, one end date — every slot. */
export const AdDiscountSwitchLazy = dynamic(() => import("./ad-discount-switch").then((m) => m.AdDiscountSwitch), { ssr: false });
/** Ad enquiries (0340): applications and messages from ad.frenzsave.com. */
export const AdEnquiriesLazy = dynamic(() => import("./ad-enquiries").then((m) => m.AdEnquiries), { ssr: false });
/** Monthly users (owner, 2026-12-05): the number behind "Over ___ users monthly" on ad.frenzsave.com. */
export const MonthlyUsersEditorLazy = dynamic(() => import("./monthly-users-editor").then((m) => m.MonthlyUsersEditor), { ssr: false });
export const AdHouseStatsLazy = dynamic(() => import("./ad-growth-controls").then((m) => m.AdHouseStats), { ssr: false });
