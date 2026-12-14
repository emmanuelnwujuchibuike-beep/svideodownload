import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let row: { value: unknown } | null = null;
let fail = false;
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => (fail ? { data: null, error: { message: "down" } } : { data: row, error: null }) }) }),
    }),
  }),
}));

const { normalizeCardUsdSwitch, cardUsdSwitchOn } = await import("./card-usd-switch");

describe("the Pay by card in USD admin switch", () => {
  it("only an explicit on counts as on", () => {
    expect(normalizeCardUsdSwitch({ on: true })).toBe(true);
    for (const v of [null, undefined, {}, { on: "true" }, { on: 1 }, true, "on"]) expect(normalizeCardUsdSwitch(v), JSON.stringify(v)).toBe(false);
  });
  it("teeth: never set, or the read fails = OFF (the button never shows on a guess)", async () => {
    row = null;
    expect(await cardUsdSwitchOn()).toBe(false);
  });
  it("teeth: a failed read is off and is not remembered", async () => {
    vi.resetModules();
    fail = true;
    const m = await import("./card-usd-switch");
    expect(await m.cardUsdSwitchOn()).toBe(false);
    fail = false;
    row = { value: { on: true } };
    expect(await m.cardUsdSwitchOn()).toBe(true);
  });
});
