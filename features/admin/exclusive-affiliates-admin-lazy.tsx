"use client";

import dynamic from "next/dynamic";

/** 0317/0318: the Exclusive affiliates console, fetched only when /admin renders its panel — off the first-load budget. */
export const ExclusiveAffiliatesAdminLazy = dynamic(() => import("./exclusive-affiliates-admin").then((m) => m.ExclusiveAffiliatesAdmin), {
  ssr: false,
  loading: () => <p className="text-xs text-muted-foreground">Loading…</p>,
});
