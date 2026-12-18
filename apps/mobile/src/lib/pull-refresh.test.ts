import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { pullSpinner } from "./pull-refresh";

describe("pull to refresh", () => {
  it("spins only for a pull that is still loading", () => {
    expect(pullSpinner(true, true)).toBe(true);
    expect(pullSpinner(false, true)).toBe(false); // the screen's own re-read: no spinner, no jump
    expect(pullSpinner(true, false)).toBe(false);
  });
  it("no screen hands its own loading state straight to RefreshControl", () => {
    for (const f of ["../app/(tabs)/index.tsx", "../app/(tabs)/messages.tsx"]) {
      const src = readFileSync(resolve(__dirname, f), "utf8");
      expect(src, f).not.toMatch(/refreshing=\{\w+\.status === "refreshing"\}/);
      expect(src, f).toContain("usePullRefresh(");
    }
  });
});
