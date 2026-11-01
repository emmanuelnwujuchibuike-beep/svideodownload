"use client";

import { useEffect } from "react";

/**
 * The full stylesheet of a fast page (lib/perf/critical-css.ts), loaded after hydration so it never holds back the
 * first paint. It is the same sheet the page imported before — the same rules in the same order — so once it lands the
 * page cascades exactly as it always did, and the parts only the browser renders (menus, sheets, the batch panel)
 * are styled before anyone can open them.
 *
 * A plain `import()` from an effect, not `next/dynamic`: a dynamic() component reached in the render pass gets its
 * CSS preloaded as a render-blocking <link>, which is the request this exists to move off the first paint.
 */
export function LateStylesheet({ sheet }: { sheet: "entry" | "app" }) {
  useEffect(() => {
    void (sheet === "app" ? import("./late-app-css") : import("./late-entry-css"));
  }, [sheet]);
  return null;
}
