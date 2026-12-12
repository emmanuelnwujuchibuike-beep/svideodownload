import type { ReactNode } from "react";

import { SavedRefresher } from "@/features/app-shell/saved-refresher";

// This section's full stylesheet. The group layout no longer imports it: the fast pages beside this folder paint from
// CSS in their own HTML instead (lib/perf/critical-css.ts). Every route in this group that is not a fast page has a
// layout like this one — lib/perf/critical-css.test.ts fails on a page without.
import "../../app.css";

export default function Layout({ children }: { children: ReactNode }) {
  // a saved setting shows at once on every page that displays it (owner 2026-12-12)
  return (
    <>
      <SavedRefresher />
      {children}
    </>
  );
}
