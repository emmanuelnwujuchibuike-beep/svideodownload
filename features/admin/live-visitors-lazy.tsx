"use client";

import dynamic from "next/dynamic";

/*
  Code-split like SignedInUsersLazy: /admin is held to a JS ceiling (lib/perf/budget.test.ts), and this tab's code
  should not load until Live activity -> Visitors is opened. The split must happen inside a client component.
*/
const LiveVisitorsPanel = dynamic(() => import("@/features/admin/live-visitors").then((m) => m.LiveVisitors), {
  loading: function Skeleton() {
    return (
      <div className="mt-6 space-y-4" aria-busy="true" aria-label="Loading visitors">
        <div className="h-28 animate-pulse rounded-2xl bg-secondary/60" />
        <div className="h-56 animate-pulse rounded-2xl bg-secondary/40" />
      </div>
    );
  },
});

export function LiveVisitorsLazy() {
  return <LiveVisitorsPanel />;
}
