"use client";

import dynamic from "next/dynamic";

/** The Phase 4 Campaign Control Centre, fetched only when /admin renders the Notifications panel — off every first-load budget. */
export const CampaignCentreLazy = dynamic(() => import("./campaign-centre").then((m) => m.CampaignCentre), {
  ssr: false,
  loading: () => <p className="text-xs text-muted-foreground">Loading…</p>,
});
