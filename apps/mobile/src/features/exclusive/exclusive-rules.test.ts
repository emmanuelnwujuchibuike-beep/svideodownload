import { FrenzsaveError } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { dobIso, matureSwitchInApp, needsAgeScreen, openRefusal, priceLine, sellsInApp, usdText } from "./exclusive-rules";

const NOW = new Date("2026-12-19T12:00:00Z");

describe("date of birth", () => {
  it("a real past date becomes YYYY-MM-DD", () => {
    expect(dobIso("7", "3", "1999", NOW)).toBe("1999-03-07");
    expect(dobIso("29", "2", "2000", NOW)).toBe("2000-02-29");
  });
  it("teeth: impossible, future or malformed dates are refused", () => {
    expect(dobIso("31", "2", "1999", NOW)).toBeNull();
    expect(dobIso("29", "2", "2001", NOW)).toBeNull();
    expect(dobIso("1", "13", "1999", NOW)).toBeNull();
    expect(dobIso("1", "1", "2030", NOW)).toBeNull();
    expect(dobIso("1", "1", "1850", NOW)).toBeNull();
    expect(dobIso("a", "1", "1999", NOW)).toBeNull();
    expect(dobIso("1", "1", "99", NOW)).toBeNull();
  });
});

describe("the age screen", () => {
  it("only a known adult skips it; an unread state never blocks", () => {
    expect(needsAgeScreen({ status: "adult", eligibleOn: null })).toBe(false);
    expect(needsAgeScreen({ status: "none", eligibleOn: null })).toBe(true);
    expect(needsAgeScreen({ status: "minor", eligibleOn: "2028-01-01" })).toBe(true);
    // fail open: the read failed or hasn't come back
    expect(needsAgeScreen(null)).toBe(false);
  });
});

describe("iPhone rules", () => {
  it("the Mature switch and any sale stay off the iPhone app", () => {
    expect(matureSwitchInApp("ios")).toBe(false);
    expect(matureSwitchInApp("android")).toBe(true);
    expect(sellsInApp("ios")).toBe(false);
    expect(sellsInApp("android")).toBe(true);
  });
  it("discover never shows a price on iPhone; inquiry shows everywhere", () => {
    const c = { totalCents: 550, periodDays: 30 };
    expect(priceLine(c, "ios")).toBeNull();
    expect(priceLine(c, "android")).toBe("$5.50 / 30 days");
    expect(priceLine({ ...c, inquiry: true, totalCents: 0 }, "ios")).toBe("Price on inquiry");
    expect(priceLine({ ...c, inquiry: true, totalCents: 0 }, "android")).toBe("Price on inquiry");
  });
});

describe("money", () => {
  it("integer cents, no floating point", () => {
    expect(usdText(550)).toBe("$5.50");
    expect(usdText(500)).toBe("$5");
    expect(usdText(123456)).toBe("$1,234.56");
    expect(usdText(5)).toBe("$0.05");
  });
});

describe("why opening a post was refused", () => {
  it("reads the server's code, not its words", () => {
    expect(openRefusal(new FrenzsaveError("bad_request", "x", 403, { code: "age_required" }))).toBe("age");
    expect(openRefusal(new FrenzsaveError("bad_request", "x", 403, { code: "mature_off" }))).toBe("mature");
    expect(openRefusal(new FrenzsaveError("bad_request", "Subscribe to see this.", 403, { error: "Subscribe to see this." }))).toBe("locked");
    expect(openRefusal(new FrenzsaveError("bad_request", "x", 401))).toBe("signin");
    expect(openRefusal(new FrenzsaveError("network", "x", 0))).toBe("other");
    // teeth: words that mention age without the code are not an age refusal
    expect(openRefusal(new FrenzsaveError("bad_request", "Confirm your age", 403, {}))).toBe("locked");
    expect(openRefusal(new Error("x"))).toBe("other");
  });
});
