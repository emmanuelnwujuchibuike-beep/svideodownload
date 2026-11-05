import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/** Owner, 2026-11-05: "the chat safe area issue wasn't fixed" — the header measures where it landed and corrects itself. */
describe("the chat header corrects itself when it lands under the clock", () => {
  const hook = src("features/social/use-safe-header-guard.ts");
  const header = src("features/social/thread-header.tsx");

  it("the header is measured and corrected — only in the installed iOS app, by exactly what is missing", () => {
    expect(header).toContain("const safeDiag = useSafeHeaderGuard(headerRef);");
    expect(header).toContain("ref={headerRef}");
    expect(hook).toContain("if (!el || !installedIos()) return;");
    expect(hook).toContain("const need = Math.max(0, Math.ceil(MIN_CONTENT_TOP - contentTop));");
    expect(hook).toContain("el.style.paddingTop = need > 0 ? `calc(0.5rem + var(--frenz-safe-top) + ${need}px)` : \"\";");
  });

  it("the measurements are shown ONLY on a device that opened the admin dashboard", () => {
    expect(hook).toContain('admin = localStorage.getItem(ADMIN_DIAG_KEY) === "1";');
    expect(hook).toContain("if (admin && need > 0) {");
    expect(src("features/admin/admin-shell.tsx")).toContain('localStorage.setItem("frenz-admin-diag", "1");');
  });
});
