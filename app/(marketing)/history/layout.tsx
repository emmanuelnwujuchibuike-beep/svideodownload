import type { ReactNode } from "react";

// This section's full stylesheet. The group layout no longer imports it: the fast pages beside this folder paint from
// CSS in their own HTML instead (lib/perf/critical-css.ts). Every route in this group that is not a fast page has a
// layout like this one — lib/perf/critical-css.test.ts fails on a page without.
import "../../entry.css";

import { InstallPromptMount } from "@/features/notifications/install-prompt-mount";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      {/* the install card — History is a bottom-nav tab outside the app shell */}
      <InstallPromptMount />
    </>
  );
}
