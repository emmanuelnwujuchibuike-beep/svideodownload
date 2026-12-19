import { describe, expect, it } from "vitest";

import { sealsFor, SEAL_LABEL } from "./seals";

describe("plan seals", () => {
  it("free wears nothing; paid plans wear their seal, site seal first", () => {
    expect(sealsFor("free", null)).toEqual([]);
    expect(sealsFor("pro")).toEqual(["pro"]);
    expect(sealsFor("business", "ai_max")).toEqual(["business", "ai_max"]);
    expect(sealsFor("free", "ai_pro")).toEqual(["ai_pro"]);
  });
  it("an unknown value never becomes a seal", () => {
    expect(sealsFor("max" as never, "ai_ultra" as never)).toEqual([]);
  });
  it("every seal has a spoken label", () => {
    for (const s of ["pro", "business", "ai_pro", "ai_max"] as const) expect(SEAL_LABEL[s]).toBeTruthy();
  });
});
