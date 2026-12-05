import type { ReactNode } from "react";

// This section's full stylesheet — like every non-fast route in this group (see ../help/layout.tsx and
// lib/perf/css-entry.test.ts, which fails on a page without one).
import "../../../entry.css";

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
