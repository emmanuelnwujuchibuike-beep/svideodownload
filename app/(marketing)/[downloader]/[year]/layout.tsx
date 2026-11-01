import type { ReactNode } from "react";

// The downloader ARTICLES keep the full stylesheet; only the downloader page itself paints from CSS in its own HTML
// (lib/perf/critical-css.ts).
import "../../../entry.css";

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
