import { afterEach, describe, expect, it, vi } from "vitest";

import { CARD_USD_COOKIE, cardUsdPicked, setCardUsdChoice } from "./pay-method-cookie";

describe("the Pay by card in USD cookie", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("only the value the sheet writes counts as the card choice", () => {
    expect(cardUsdPicked("1")).toBe(true);
    for (const v of ["", "0", "true", undefined, null]) expect(cardUsdPicked(v), String(v)).toBe(false);
  });

  it("the card button sets it briefly; the other button clears it", () => {
    const writes: string[] = [];
    vi.stubGlobal("location", { protocol: "https:" });
    vi.stubGlobal("document", {
      set cookie(v: string) {
        writes.push(v);
      },
    });
    setCardUsdChoice(true);
    setCardUsdChoice(false);
    expect(writes[0]).toMatch(new RegExp(`^${CARD_USD_COOKIE}=1; Max-Age=120; Path=/; SameSite=Lax; Secure$`));
    expect(writes[1]).toMatch(new RegExp(`^${CARD_USD_COOKIE}=; Max-Age=0;`));
  });

  it("teeth: a sandboxed embed whose cookie write throws never breaks the payment sheet", () => {
    vi.stubGlobal("location", { protocol: "https:" });
    vi.stubGlobal("document", {
      set cookie(_v: string) {
        throw new Error("SecurityError");
      },
    });
    expect(() => setCardUsdChoice(true)).not.toThrow();
  });
});
