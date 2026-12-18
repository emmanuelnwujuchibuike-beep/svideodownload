import { describe, expect, it } from "vitest";

import { depositAmount, depositResultText, nairaText, usdText } from "./deposit";

const rules = { enabled: true, holdHours: 1, minCents: 100, maxCents: 500_000 };

describe("depositAmount", () => {
  it("turns coins into US cents at the wallet's rate", () => {
    expect(depositAmount("12.5", 100, rules)).toEqual({ ok: true, amountCents: 1250 });
    expect(depositAmount("10", 50, rules)).toEqual({ ok: true, amountCents: 500 });
  });
  it("refuses empty, malformed and out-of-range amounts", () => {
    expect(depositAmount(" ", 100, rules)).toEqual({ ok: false, reason: "empty" });
    expect(depositAmount("1.234", 100, rules)).toEqual({ ok: false, reason: "invalid" });
    expect(depositAmount("0.5", 100, rules)).toEqual({ ok: false, reason: "range" });
    expect(depositAmount("5001", 100, rules)).toEqual({ ok: false, reason: "range" });
  });
});

describe("deposit text", () => {
  it("formats dollars", () => expect(usdText(1250)).toBe("$12.50"));
  it("formats naira from kobo", () => {
    expect(nairaText(150_000)).toBe("₦1,500.00");
    expect(nairaText(24_970_005)).toBe("₦249,700.05");
  });
  it("only on_hold claims the payment arrived", () => {
    expect(depositResultText("on_hold", 1).text).toMatch(/received/);
    for (const s of ["pending", "review", "failed"] as const) expect(depositResultText(s, 1).text).not.toMatch(/received/);
    expect(depositResultText("failed", 1).tone).toBe("error");
  });
});
